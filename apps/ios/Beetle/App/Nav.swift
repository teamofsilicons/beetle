import SwiftUI
import Observation

/// Where the carbon is in the app.
enum Screen: Hashable {
    case chat(String)
    case newChat, newGroup
    /// Making a silicon; with `resume`, finishing one that was made and never deployed.
    case newSilicon(resume: String?)
    /// What a silicon asked for (SiliconAskPhone.swift).
    case siliconAsk(String)
    case settings
    /// A section of Settings, the Home's models, and the models of one kind of work.
    case settingsPart(SettingsPart)
    case homeModels
    case homeLane(String)
    case phoneTools
    /// The carbon's computers, a terminal or job on one of them (by its id), and what silicons did there.
    case computers
    case terminal(String)
    case computerLog
    /// Another device's own page in Settings (by its id among the devices).
    case device(String)
    case info(String)
    /// A chat's files, links and audio; what is pinned in it; and finding a message in it.
    case shared(String)
    case links(String)
    case pins(String)
    case search(String)
    /// A silicon's logs, and the parts of its settings (by its handle).
    case logs(String)
    case siliconModels(String)
    case siliconApps(String)
    case siliconDetails(String)
    case siliconMinds(String)
    /// Who in an organization can use a silicon, and the organization's pages.
    case siliconWho(String)
    case org(OrgRoute)
    /// What another app shared, waiting for the chat it goes to.
    case shareTo
}

extension Screen {
    /// Esc leaves it. Not where something is written that would be lost, and not a terminal, whose programs have an Esc of their own.
    var escapes: Bool {
        switch self {
        case .chat, .newGroup, .newSilicon, .siliconAsk, .terminal, .siliconMinds, .siliconDetails, .shareTo: false
        case .org(let r): r.section != .profile
        default: true
        }
    }
}

/// A plain back stack on top of the list of chats: each page on top of the one it was opened from.
@MainActor
@Observable
final class Nav {
    var path: [Screen] = []

    var top: Screen? { path.last }

    func go(_ s: Screen) {
        // Who came by a link to one silicon is asked how they use Beetle once they want one of their own.
        if s == .newSilicon(resume: nil), Beetle.repo.me?.start == .later { Begin.shared.asked { [weak self] in self?.go(s) }; return }
        if path.last == s { return }
        // Its sections stand where the chats were only when nothing is under it.
        if s == .settings, wide, path.first?.ofSettings != true { path = [s]; return }
        // Opening a page that is already open somewhere below goes back to it.
        if let at = path.firstIndex(of: s) { path.removeSubrange((at + 1)...); return }
        path.append(s)
    }

    /// Its chat is open.
    func shows(_ key: String) -> Bool { path.contains(.chat(key)) }

    /// The carbon's Home.
    func home() { settings(.home) }

    /// The organization's pages are in Settings, as its sections are.
    func org(_ r: OrgRoute) {
        let s = Screen.org(r)
        if path.contains(s) { go(s); return }
        if r.at == nil, path.isEmpty || path.first == .settings || path.first?.ofSettings == true { path = wide ? [s] : [.settings, s] } else { path.append(s) }
    }
    /// From one of them that is no more.
    func orgBack(to r: OrgRoute) { back(); if top != .org(r) { go(.org(r)) } }
    func who(_ handle: String) { go(.siliconWho(handle)) }
    func privacy() { settings(.privacy) }

    /// A section of Settings, with Settings under it; beside its sections where they stay (an iPad).
    func settings(_ p: SettingsPart) { path = Nav.opening(p, on: path, wide: wide) }

    nonisolated static func opening(_ p: SettingsPart, on path: [Screen], wide: Bool) -> [Screen] {
        if wide { return [p.screen] }
        if let at = path.firstIndex(of: .settings) { return Array(path[...at]) + [p.screen] }
        if let at = path.firstIndex(of: p.screen) { return Array(path[...at]) }
        return (path.isEmpty ? [.settings] : path) + [p.screen]
    }

    /// The same pages after the window became wide, or narrow: the sections of Settings are then beside them, or under them.
    nonisolated static func settled(_ path: [Screen], wide: Bool) -> [Screen] {
        if wide, path.count > 1, path[0] == .settings, path[1].part != nil { return Array(path.dropFirst()) }
        if !wide, path.first?.part != nil { return [.settings] + path }
        return path
    }

    /// Opens a chat on top of the list, whatever was open.
    func openChat(_ key: String) {
        if path == [.chat(key)] { return }
        path = [.chat(key)]
    }

    /// A chat at one of its messages: from a search, a pin or a list of files.
    func openChat(_ key: String, at e: Entry) {
        ChatModel.of(key).goal = ChatGoal(id: e.id, entry: e)
        if let at = path.firstIndex(of: .chat(key)) { path.removeSubrange((at + 1)...) } else { path = [.chat(key)] }
    }

    /// A silicon's chat, or the page that finishes one that was never deployed.
    func openSilicon(_ key: String, unfinished: Bool) {
        // In place of what is open: beside the list (iPad) a chat would otherwise pile up on the one before.
        if unfinished { let s = Screen.newSilicon(resume: String(key.dropFirst(2))); if path != [s] { path = [s] } } else { openChat(key) }
    }

    func back() { if !path.isEmpty { path.removeLast() } }

    /// Esc in a chat with nothing else to close: the list, and no chat. On a real keyboard the keys are the list's then, on the one that was.
    func leave(_ key: String) {
        guard path.last == .chat(key) else { return }
        path.removeLast()
        if path.isEmpty { left = key }
    }
    /// The chat that was just left so: the list takes the keys for it.
    var left: String?

    /// The search box over the chats has the keyboard.
    var finding = false
    /// To the list, with the keyboard in its search box.
    func find() { if !wide { path = [] }; finding = true }
    /// The list is beside what is open, not under it.
    var wide = false

    /// The chat under (or over) this one in the list; at either end it stays. The first when it is there no more.
    nonisolated static func step(_ from: String, in keys: [String], by: Int) -> String? {
        guard let i = keys.firstIndex(of: from) else { return keys.first }
        return keys[min(max(0, i + by), keys.count - 1)]
    }

    /// The chat after (or before) the one open, going round at the ends; the first when none is.
    nonisolated static func beside(_ now: Screen?, in keys: [String], by: Int) -> String? {
        guard !keys.isEmpty else { return nil }
        guard case .chat(let k)? = now, let i = keys.firstIndex(of: k) else { return by > 0 ? keys.first : keys.last }
        return keys[((i + by) % keys.count + keys.count) % keys.count]
    }

    /// A page that is no more (its chat was removed) goes, with whatever was opened from it.
    func close(_ s: Screen) { if let at = path.firstIndex(of: s) { path.removeSubrange(at...) } }
    /// As Beetle opens: the list, and no chat.
    func reset() { path = []; left = nil; finding = false }
}
