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
    case usage
    case settings
    case phoneTools
    /// The carbon's computers, a terminal or job on one of them (by its id), and what silicons did there.
    case computers
    case terminal(String)
    case computerLog
    /// Another device's own page in Phone tools (by its id among the devices).
    case device(String)
    case homeSetup
    case info(String)
    /// A chat's files, links and audio; what is pinned in it; and finding a message in it.
    case shared(String)
    case pins(String)
    case search(String)
    /// A silicon's logs, and the parts of its settings (by its handle).
    case logs(String)
    case siliconModels(String)
    case siliconApps(String)
    case siliconDetails(String)
    case siliconMinds(String)
    /// What another app shared, waiting for the chat it goes to.
    case shareTo
}

/// A plain back stack on top of the list of chats: each page on top of the one it was opened from.
@MainActor
@Observable
final class Nav {
    var path: [Screen] = []

    var top: Screen? { path.last }

    func go(_ s: Screen) {
        if path.last == s { return }
        // Opening a page that is already open somewhere below goes back to it.
        if let at = path.firstIndex(of: s) { path.removeSubrange((at + 1)...); return }
        path.append(s)
    }

    /// The carbon's Home.
    func home() { HomePage.open() }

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

    /// The search box over the chats has the keyboard.
    var finding = false
    /// To the list, with the keyboard in its search box.
    func find() { if !wide { path = [] }; finding = true }
    /// The list is beside what is open, not under it.
    var wide = false

    /// The chat after (or before) the one open, going round at the ends; the first when none is.
    nonisolated static func beside(_ now: Screen?, in keys: [String], by: Int) -> String? {
        guard !keys.isEmpty else { return nil }
        guard case .chat(let k)? = now, let i = keys.firstIndex(of: k) else { return by > 0 ? keys.first : keys.last }
        return keys[((i + by) % keys.count + keys.count) % keys.count]
    }

    /// A page that is no more (its chat was removed) goes, with whatever was opened from it.
    func close(_ s: Screen) { if let at = path.firstIndex(of: s) { path.removeSubrange(at...) } }
    func reset() { path = [] }
}
