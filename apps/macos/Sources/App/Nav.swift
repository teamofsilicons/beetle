import SwiftUI
import Observation

/// What fills the window beside the list of chats.
enum Screen: Hashable {
    case chat(String)
    /// Making a silicon; with `resume`, finishing one that was made and never deployed.
    case newSilicon(resume: String?)
    /// A silicon's own settings, at one of their parts.
    case silicon(String, SiliconPart)
    // These lie in Settings, over the window (`SettingsSpot`): going to one opens it there.
    /// The carbon's Home: AI accounts, and which model does what.
    case home
    case usage
    /// What silicons may do on this Mac.
    case computer
    /// Every terminal a silicon has open here.
    case terminals

    /// The chat this page belongs to in the list, which stays marked there.
    var chatKey: String? {
        switch self {
        case .chat(let k): return k
        case .silicon(let h, _): return "s:\(h)"
        case .newSilicon(let h?): return "s:\(h)"
        default: return nil
        }
    }
}

/// What the column to the right of a chat shows.
enum Beside: Hashable { case info, pins, files, search }

/// What comes up over the window.
enum Over: Hashable, Identifiable {
    case newChat, newGroup, requests, hidden, quick
    /// A group's link, by its token.
    case join(String)
    /// What a silicon asked for (SiliconAskMac.swift).
    case ask(String)
    var id: Self { self }
}

/// Where the carbon is, with the way back (⌘[ and ⌘]).
@MainActor
@Observable
final class Nav {
    private(set) var page: Screen?
    private(set) var before: [Screen] = []
    private(set) var after: [Screen] = []
    var over: Over?
    /// The column beside a chat, kept as the chats change.
    var beside: Beside?
    var sidebar = true
    /// Asks the list of chats for its search field (⌘F with no chat open, ⌘⇧F).
    var searching = 0
    /// Asks the open chat for its message field.
    var writing = 0

    func go(_ s: Screen) {
        // Who came by a link to one silicon is asked how they use Beetle once they want one of their own.
        if s == .newSilicon(resume: nil), Beetle.repo.me?.start == .later { Begin.shared.asked { [weak self] in self?.go(s) }; return }
        over = nil
        if let spot = SettingsSpot(screen: s) { SettingsPlace.shared.show(spot); return }
        SettingsPlace.shared.close()
        guard s != page else { return }
        if let page { before.append(page); if before.count > 60 { before.removeFirst() } }
        after = []
        set(s)
    }

    /// Another part of the page that is open: the way back leads to what was before it, not through each part.
    func swap(_ s: Screen) { if let spot = SettingsSpot(screen: s) { SettingsPlace.shared.swap(spot) } else { set(s) } }

    func openChat(_ key: String) { go(.chat(key)) }

    /// A chat at one of its messages: from a search, a pin or a list of files.
    func openChat(_ key: String, at e: Entry) {
        ChatModel.of(key).goal = ChatGoal(id: e.id, entry: e)
        openChat(key)
    }

    // Pages of the organization, which lie in Settings; `orgBack`: from one that is no more.
    func org(_ r: OrgRoute) { over = nil; SettingsPlace.shared.show(SettingsSpot(r)) }
    func orgBack(to r: OrgRoute) { SettingsPlace.shared.back(to: SettingsSpot(r)) }
    /// Who can use a silicon.
    func who(_ handle: String) { go(.silicon(handle, .who)) }
    func privacy() { SettingsPlace.shared.show(SettingsSpot(.privacy)) }

    /// Its chat is what they look at.
    func shows(_ key: String) -> Bool { page?.chatKey == key }

    /// The carbon's Home.
    func home() { go(.home) }

    /// A silicon's chat, or the page that finishes one that was never deployed.
    func openSilicon(_ key: String, unfinished: Bool) {
        go(unfinished ? .newSilicon(resume: String(key.dropFirst(2))) : .chat(key))
    }

    func open(_ item: RailItem) { openSilicon(item.key, unfinished: item.unfinished) }

    func back() {
        guard let last = before.popLast() else { page = nil; return }
        if let page { after.append(page) }
        set(last)
    }

    /// Esc in a chat with nothing else to close: no chat is open, and the keys are the list's, on the one that was. (The way back leads
    /// there again.) What was typed stays in it as its draft.
    func leave() {
        guard case .chat(let key)? = page, let now = page else { return }
        before.append(now)
        after = []
        page = nil
        if !sidebar { sidebar = true }
        left = key
    }
    /// The chat that was just left so: the list takes the keys for it.
    var left: String?

    func forward() {
        guard let next = after.popLast() else { return }
        if let page { before.append(page) }
        set(next)
    }

    /// A page that is no more (its chat was removed) goes.
    func close(_ s: Screen) {
        before.removeAll { $0 == s }
        after.removeAll { $0 == s }
        if page == s { page = nil; if let last = before.popLast() { set(last) } }
    }

    /// Everything of a chat that is gone: the chat, its silicon's settings.
    func closeAll(of key: String) {
        before.removeAll { $0.chatKey == key }
        after.removeAll { $0.chatKey == key }
        if page?.chatKey == key { page = nil }
        if key.hasPrefix("s:") { SettingsPlace.shared.gone(String(key.dropFirst(2))) }
    }

    /// As Beetle opens: the list, and no chat. Where somebody is asked about a page they left, that stays.
    func reset() { SettingsPlace.shared.close(); page = nil; before = []; after = []; over = nil; beside = nil; left = nil }

    private func set(_ s: Screen) { page = s }

    /// The chat above or below the open one in the list (⌥⌘↑ and ⌥⌘↓).
    func step(_ by: Int, in keys: [String]) {
        guard !keys.isEmpty else { return }
        let at = page?.chatKey.flatMap { keys.firstIndex(of: $0) }
        let next = at.map { min(max(0, $0 + by), keys.count - 1) } ?? (by > 0 ? 0 : keys.count - 1)
        if let item = Beetle.repo.item(keys[next]) { open(item) }
    }
}
