import AppKit
import SwiftUI

/// Beetle's menus in the menu bar. Every item is looked at when its menu opens and when its keys are
/// pressed, so what can't be done now is greyed out and nothing is left as it was at launch.
@MainActor
enum MenuBar {
    static func make() -> NSMenu {
        let bar = KeyedMenu()
        for m in [app(), file(), edit(), view(), chat(), silicons(), window(), help()] {
            let top = NSMenuItem(title: m.title, action: nil, keyEquivalent: "")
            top.submenu = m
            bar.addItem(top)
        }
        return bar
    }

    private static var repo: Repo { Beetle.repo }
    private static var nav: Nav { Beetle.nav }
    private static var page: ChatPage? { ChatPage.current }
    private static var item: RailItem? { nav.page?.chatKey.flatMap { repo.item($0) } }
    private static var signedIn: Bool { repo.me != nil }
    private static var makes: Bool { repo.me?.can.make == true }
    private static var hasHome: Bool { repo.me?.can.home == true }

    private static func menu(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
        let m = LiveMenu(title: title)
        items.forEach(m.addItem)
        return m
    }
    private static var line: NSMenuItem { .separator() }

    /// Something the system's own controls answer to: copying in a text field, closing the window in front.
    private static func theirs(_ title: String, _ action: String, _ key: String = "", _ with: NSEvent.ModifierFlags = .command) -> NSMenuItem {
        let i = NSMenuItem(title: title, action: Selector((action)), keyEquivalent: key)
        i.keyEquivalentModifierMask = with
        return i
    }
    private static func sub(_ m: NSMenu, on: @escaping @MainActor () -> Bool = { true }) -> NSMenuItem {
        let i = MenuAction(title: m.title, on: on) {}
        i.submenu = m
        return i
    }
    private static func inWindow(_ run: @escaping @MainActor () -> Void) -> @MainActor () -> Void { { Windows.main(); run() } }
    private static func beside(_ b: Beside) { withAnimation(Slide.animation) { nav.beside = nav.beside == b ? nil : b } }

    // ---------- the menus ----------

    private static func app() -> NSMenu {
        let services = NSMenu(title: "Services")
        NSApp.servicesMenu = services
        let s = NSMenuItem(title: "Services", action: nil, keyEquivalent: "")
        s.submenu = services
        return menu("Beetle", [
            MenuAction(title: "About Beetle") { NSApp.orderFrontStandardAboutPanel(options: [.applicationName: "Beetle", .credits: NSAttributedString(string: "")]) },
            MenuAction(title: "Check for Updates…") { Beetle.updates.check(told: true) },
            line,
            MenuAction(title: "Settings…", key: ",", on: { signedIn }) { Windows.settings() },
            line, s, line,
            theirs("Hide Beetle", "hide:", "h"), theirs("Hide Others", "hideOtherApplications:", "h", [.command, .option]), theirs("Show All", "unhideAllApplications:"),
            line, theirs("Quit Beetle", "terminate:", "q"),
        ])
    }

    private static func file() -> NSMenu {
        menu("File", [
            MenuAction(title: "New Chat", key: "n", on: { signedIn }, run: inWindow { nav.over = .newChat }),
            MenuAction(title: "New Group", key: "n", with: [.command, .shift], on: { signedIn }, run: inWindow { nav.over = .newGroup }),
            MenuAction(title: "New Silicon", key: "n", with: [.command, .option], on: { makes }, run: inWindow { nav.go(.newSilicon(resume: nil)) }),
            line,
            MenuAction(title: "Attach File…", key: "a", with: [.command, .shift], on: { page != nil }) { page?.files() },
            line, theirs("Close", "performClose:", "w"),
            line, MenuAction(title: "Print…", key: "p", on: { OpenWindow.front.map { !$0.loading && !$0.printing && $0.problem == nil } ?? false }) { OpenWindow.front?.print() },
        ])
    }

    /// The same under a second key, not shown.
    private static func also(_ i: NSMenuItem) -> NSMenuItem { i.isHidden = true; i.allowsKeyEquivalentWhenHidden = true; return i }

    private static func edit() -> NSMenu {
        func find() { Windows.main(); nav.sidebar = true; nav.searching += 1 }
        return menu("Edit", [
            theirs("Undo", "undo:", "z"), theirs("Redo", "redo:", "z", [.command, .shift]), line,
            theirs("Cut", "cut:", "x"), theirs("Copy", "copy:", "c"), theirs("Paste", "paste:", "v"), theirs("Paste and Match Style", "pasteAsPlainText:", "v", [.command, .option, .shift]),
            theirs("Delete", "delete:"), theirs("Select All", "selectAll:", "a"), line,
            MenuAction(title: "Find…", key: "f", on: { signedIn }) {
                if case .chat? = nav.page, repo.features.search, NSApp.keyWindow === Windows.mainWindow { nav.beside = .search } else { find() }
            },
            MenuAction(title: "Find in All Chats…", key: "k", on: { signedIn }) { find() },
            also(MenuAction(title: "Find in All Chats…", key: "f", with: [.command, .shift], on: { signedIn }) { find() }),
            line,
            sub(menu("Spelling and Grammar", [
                theirs("Show Spelling and Grammar", "showGuessPanel:", ":"), theirs("Check Document Now", "checkSpelling:", ";"), line,
                theirs("Check Spelling While Typing", "toggleContinuousSpellChecking:"),
            ])),
        ])
    }

    private static func view() -> NSMenu {
        func look(_ title: String, _ v: String) -> NSMenuItem { MenuAction(title: title, checked: { Prefs.shared.appearance == v }) { Prefs.shared.appearance = v; Appearance.apply() } }
        return menu("View", [
            MenuAction(title: "Hide Chats", key: "s", with: [.command, .control], name: { nav.sidebar ? "Hide Chats" : "Show Chats" }, on: { signedIn }) { withAnimation(Slide.animation) { nav.sidebar.toggle() } },
            line,
            MenuAction(title: "Chat Details", key: "i", on: { page != nil }) { beside(.info) },
            MenuAction(title: "Pinned Messages", key: "p", with: [.command, .option], on: { page != nil && repo.features.pins }) { beside(.pins) },
            MenuAction(title: "Files and Links", key: "l", with: [.command, .option], on: { page != nil && repo.features.shared }) { beside(.files) },
            line,
            MenuAction(title: "Back", key: "[", on: { SettingsPlace.shared.open || !nav.before.isEmpty }) { if SettingsPlace.shared.open { SettingsPlace.shared.back() } else { nav.back() } },
            MenuAction(title: "Forward", key: "]", on: { !SettingsPlace.shared.open && !nav.after.isEmpty }) { nav.forward() },
            line,
            sub(menu("Appearance", [look("As This Mac", "system"), look("Light", "light"), look("Dark", "dark")])),
            // Full screen: the system adds it.
        ])
    }

    private static func chat() -> NSMenu {
        let any = { !repo.items.isEmpty }
        let to = LiveMenu(title: "Go to") {
            repo.items.prefix(9).enumerated().map { i, it in MenuAction(title: it.name, key: "\(i + 1)", run: inWindow { nav.open(it) }) }
        }
        return menu("Chat", [
            MenuAction(title: "Next Chat", key: "\u{F701}", with: [.command, .option], on: any) { nav.step(1, in: Sidebar.order) },
            MenuAction(title: "Previous Chat", key: "\u{F700}", with: [.command, .option], on: any) { nav.step(-1, in: Sidebar.order) },
            sub(to, on: any),
            line,
            MenuAction(title: "Write a Message", key: "l", on: { page != nil }) { nav.writing += 1 },
            MenuAction(title: "Call", key: "c", with: [.command, .control], on: { page?.canCall == true }) { page?.call() },
            MenuAction(title: "Video Call", key: "v", with: [.command, .control], on: { page?.canVideo == true }) { page?.call(video: true) },
            MenuAction(title: "Stop Reply", key: ".", on: { page?.replying == true }) { page?.stop() },
            MenuAction(title: "Start Fresh…", on: { page?.model.silicon == true }) { page?.fresh() },
            line,
            MenuAction(title: "Pin Chat", name: { item?.pin == nil ? "Pin Chat" : "Unpin Chat" }, on: { item != nil }) { if let item { repo.pin(item, item.pin == nil) } },
            MenuAction(title: "Mute", key: "m", with: [.command, .option, .shift], name: { item?.muted == true ? "Unmute" : "Mute" }, on: { item != nil && item?.unfinished != true }) { if let item { repo.mute(item.key, !item.muted) } },
            MenuAction(title: "Hide from Beetle", on: { item != nil }) { if let item { repo.setHidden(item, true) } },
        ])
    }

    private static func silicons() -> NSMenu {
        LiveMenu(title: "Silicons") {
            var out: [NSMenuItem] = [
                MenuAction(title: "Home", key: "h", with: [.command, .shift], on: { hasHome }, run: inWindow { nav.go(.home) }),
                MenuAction(title: "Usage", on: { hasHome }, run: inWindow { nav.go(.usage) }),
            ]
            if Beetle.mac.available {
                out += [line,
                        MenuAction(title: "Computer Use", on: { signedIn }, run: inWindow { nav.go(.computer) }),
                        MenuAction(title: "Terminals", key: "t", with: [.command, .control], on: { signedIn }, run: inWindow { nav.go(.terminals) }),
                        MenuAction(title: "Stop Everything", key: ".", with: [.command, .option], on: { !ThisMac.silicons.isEmpty }) { ThisMac.stopAll() }]
            }
            let mine = repo.silicons.prefix(12)
            if !mine.isEmpty { out.append(line) }
            return out + mine.map { s in
                sub(menu(s.name, [
                    MenuAction(title: "Open Chat", run: inWindow { nav.openSilicon("s:\(s.handle)", unfinished: repo.item("s:\(s.handle)")?.unfinished == true) }),
                    MenuAction(title: "Settings", run: inWindow { nav.go(.silicon(s.handle, .general)) }),
                    MenuAction(title: "Logs", run: inWindow { nav.go(.silicon(s.handle, .logs)) }),
                ]))
            }
        }
    }

    private static func window() -> NSMenu {
        let m = LiveMenu(title: "Window") {
            // The accounts here, where there are several: each has its chats in this one window.
            let all = Accounts.shared.several ? Accounts.shared.rows : []
            return [theirs("Minimize", "performMiniaturize:", "m"), theirs("Zoom", "performZoom:"), line,
                    MenuAction(title: "Beetle", key: "0") { Windows.main() }]
                + (all.isEmpty ? [] : [line] + all.enumerated().map { i, a in
                    MenuAction(title: "\(a.place) (\(AccountWords.bare(a.owner.accountId)))", key: i < 9 ? "\(i + 1)" : "", with: [.command, .option], run: inWindow { Accounts.shared.choose(a) })
                })
                + [line, theirs("Bring All to Front", "arrangeInFront:")]
        }
        NSApp.windowsMenu = m
        return m
    }

    private static func help() -> NSMenu {
        let m = menu("Help", [MenuAction(title: "Help and Shortcuts", on: { signedIn }) { Windows.settings(SettingsSpot(.help)) }, MenuAction(title: "Beetle Help") { if let u = URL(string: "\(Config.baseURL)/docs/") { NSWorkspace.shared.open(u) } }])
        NSApp.helpMenu = m
        return m
    }
}

/// The bar itself. Keys can be pressed for items no one has opened the menu of yet (⌘1 for the first
/// chat), so what is made anew is made before they are looked for.
private final class KeyedMenu: NSMenu {
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if !event.modifierFlags.isDisjoint(with: [.command, .control]) { freshen(self) }
        return super.performKeyEquivalent(with: event)
    }
    private func freshen(_ m: NSMenu) {
        if let live = m as? LiveMenu { live.menuNeedsUpdate(live) }
        for i in m.items { if let s = i.submenu, s !== NSApp.servicesMenu { freshen(s) } }
    }
}

/// A menu whose items are made anew each time it is needed, when `fresh` is given.
final class LiveMenu: NSMenu, NSMenuDelegate {
    private var fresh: (@MainActor () -> [NSMenuItem])?

    init(title: String, _ fresh: (@MainActor () -> [NSMenuItem])? = nil) {
        self.fresh = fresh
        super.init(title: title)
        if fresh != nil { delegate = self; menuNeedsUpdate(self) }
    }
    required init(coder: NSCoder) { fatalError("not kept in a file") }

    func menuNeedsUpdate(_ menu: NSMenu) {
        guard let fresh else { return }
        removeAllItems()
        fresh().forEach(addItem)
    }
}

/// An item that knows by itself whether it can be used now, what it is called now, and what it does.
final class MenuAction: NSMenuItem, NSMenuItemValidation {
    private let run: @MainActor () -> Void
    private let on: @MainActor () -> Bool
    private let name: (@MainActor () -> String)?
    private let checked: (@MainActor () -> Bool)?

    init(title: String, key: String = "", with: NSEvent.ModifierFlags = .command, name: (@MainActor () -> String)? = nil, checked: (@MainActor () -> Bool)? = nil, on: @escaping @MainActor () -> Bool = { true }, run: @escaping @MainActor () -> Void) {
        self.run = run; self.on = on; self.name = name; self.checked = checked
        super.init(title: title, action: #selector(fire), keyEquivalent: key)
        keyEquivalentModifierMask = with
        target = self
    }
    required init(coder: NSCoder) { fatalError("not kept in a file") }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        if let name { title = name() }
        if let checked { state = checked() ? .on : .off }
        return on()
    }

    @objc private func fire() {
        // With nothing to select, macOS gives ⌘A to the item for ⌘⇧A.
        if keyEquivalentModifierMask.contains(.shift), let e = NSApp.currentEvent, e.type == .keyDown, !e.modifierFlags.contains(.shift) { return }
        let run = run
        Task { @MainActor in run() }
    }
}
