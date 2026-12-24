import SwiftUI

/// The menu bar's menus while Beetle is in front.
struct BeetleCommands: Commands {
    private var repo: Repo { Beetle.repo }
    private var nav: Nav { Beetle.nav }

    var body: some Commands {
        CommandGroup(replacing: .appInfo) { AboutItem() }
        CommandGroup(after: .appInfo) { Item("Check for Updates…") { Beetle.updates.check(told: true) } }
        CommandGroup(replacing: .appSettings) { Item("Settings…", ",") { Windows.settings() } }
        CommandGroup(replacing: .newItem) { FileItems() }
        CommandGroup(after: .textEditing) { FindItems() }
        CommandGroup(replacing: .sidebar) { ViewItems() }
        CommandMenu("Chat") { ChatItems() }
        CommandMenu("Silicons") { SiliconItems() }
        CommandGroup(before: .windowArrangement) { Item("Beetle", "0") { Windows.main() } }
        CommandGroup(replacing: .help) {
            Item("Beetle Help") { NSWorkspace.shared.open(URL(string: "\(Config.baseURL)/docs/")!) }
        }
    }
}

/// One item of a menu.
private struct Item: View {
    var title: String
    var key: KeyEquivalent?
    var with: EventModifiers
    var run: () -> Void

    init(_ title: String, _ key: KeyEquivalent? = nil, _ with: EventModifiers = .command, run: @escaping () -> Void) {
        self.title = title; self.key = key; self.with = with; self.run = run
    }

    var body: some View {
        if let key { Button(title, action: run).keyboardShortcut(key, modifiers: with) } else { Button(title, action: run) }
    }
}

private struct AboutItem: View {
    var body: some View {
        Button("About Beetle") { NSApp.orderFrontStandardAboutPanel(options: [.applicationName: "Beetle", .credits: NSAttributedString(string: "")]) }
    }
}

private struct FileItems: View {
    var body: some View {
        let on = Beetle.repo.me != nil
        Item("New Chat", "n") { open { Beetle.nav.over = .newChat } }.disabled(!on)
        Item("New Group", "n", [.command, .shift]) { open { Beetle.nav.over = .newGroup } }.disabled(!on)
        Item("New Silicon", "n", [.command, .option]) { open { Beetle.nav.go(.newSilicon(resume: nil)) } }.disabled(Beetle.repo.me?.member != true)
        Divider()
        Item("Attach File…", "a", [.command, .shift]) { ChatPage.current?.files() }.disabled(ChatPage.current == nil)
    }

    private func open(_ run: () -> Void) { Windows.main(); run() }
}

private struct FindItems: View {
    var body: some View {
        Divider()
        Item("Find…", "f") {
            if case .chat? = Beetle.nav.page, Beetle.repo.features.search { Beetle.nav.beside = .search } else { find() }
        }
        Item("Find in All Chats…", "f", [.command, .shift]) { find() }
    }

    private func find() { Windows.main(); Beetle.nav.sidebar = true; Beetle.nav.searching += 1 }
}

private struct ViewItems: View {
    @Bindable private var prefs = Prefs.shared

    var body: some View {
        let nav = Beetle.nav
        let chat = ChatPage.current != nil
        Item(nav.sidebar ? "Hide Chats" : "Show Chats", "s", [.command, .control]) { withAnimation(.snappy(duration: 0.25)) { nav.sidebar.toggle() } }
        Divider()
        Item("Chat Details", "i") { beside(.info) }.disabled(!chat)
        Item("Pinned Messages", "p", [.command, .option]) { beside(.pins) }.disabled(!chat || !Beetle.repo.features.pins)
        Item("Files and Links", "l", [.command, .option]) { beside(.files) }.disabled(!chat || !Beetle.repo.features.shared)
        Divider()
        Item("Back", "[") { nav.back() }.disabled(nav.before.isEmpty)
        Item("Forward", "]") { nav.forward() }.disabled(nav.after.isEmpty)
        Divider()
        Picker("Appearance", selection: $prefs.appearance) {
            Text("As This Mac").tag("system")
            Text("Light").tag("light")
            Text("Dark").tag("dark")
        }
        .onChange(of: prefs.appearance) { Appearance.apply() }
        Divider()
    }

    private func beside(_ b: Beside) { withAnimation(.snappy(duration: 0.25)) { Beetle.nav.beside = Beetle.nav.beside == b ? nil : b } }
}

private struct ChatItems: View {
    var body: some View {
        let nav = Beetle.nav, repo = Beetle.repo
        let item = nav.page?.chatKey.flatMap { repo.item($0) }
        let page = ChatPage.current
        Item("Next Chat", .downArrow, [.command, .option]) { nav.step(1, in: Sidebar.order) }.disabled(repo.items.isEmpty)
        Item("Previous Chat", .upArrow, [.command, .option]) { nav.step(-1, in: Sidebar.order) }.disabled(repo.items.isEmpty)
        Menu("Go to") {
            ForEach(Array(repo.items.prefix(9).enumerated()), id: \.element.key) { i, it in
                Item(it.name, KeyEquivalent(Character("\(i + 1)"))) { Windows.main(); nav.open(it) }
            }
        }
        .disabled(repo.items.isEmpty)
        Divider()
        Item("Write a Message", "l") { nav.writing += 1 }.disabled(page == nil)
        Item("Call", "c", [.command, .control]) { page?.call() }.disabled(page == nil || page?.canCall != true)
        Item("Stop Reply", ".") { page?.stop() }.disabled(page?.replying != true)
        Item("New Session") { page?.fresh() }.disabled(page?.model.silicon != true)
        Divider()
        Item(item?.pin == nil ? "Pin Chat" : "Unpin Chat") { if let item { repo.pin(item, item.pin == nil) } }.disabled(item == nil)
        Item(item?.muted == true ? "Unmute" : "Mute", "m", [.command, .option, .shift]) { if let item { repo.mute(item.key, !item.muted) } }.disabled(item == nil || item?.unfinished == true)
        Item("Hide from Beetle") { if let item { repo.setHidden(item, true) } }.disabled(item == nil)
    }
}

private struct SiliconItems: View {
    var body: some View {
        let nav = Beetle.nav, repo = Beetle.repo, mac = Beetle.mac
        let member = repo.me?.member == true
        Item("Home", "h", [.command, .shift]) { Windows.main(); nav.go(.home) }.disabled(!member)
        Item("Usage") { Windows.main(); nav.go(.usage) }.disabled(!member)
        Divider()
        Item("Computer Access") { Windows.main(); nav.go(.computer) }.disabled(repo.me == nil)
        Item("Terminals", "t", [.command, .control]) { Windows.main(); nav.go(.terminals) }.disabled(repo.me == nil)
        Item("Stop Everything", ".", [.command, .shift]) { mac.stopEverything() }.disabled(mac.runningCount == 0)
        Divider()
        ForEach(repo.silicons.prefix(12)) { s in
            Menu(s.name) {
                Item("Open Chat") { Windows.main(); nav.openSilicon("s:\(s.handle)", unfinished: repo.item("s:\(s.handle)")?.unfinished == true) }
                Item("Settings") { Windows.main(); nav.go(.silicon(s.handle, .general)) }
                Item("Logs") { Windows.main(); nav.go(.silicon(s.handle, .logs)) }
            }
        }
    }
}
