import SwiftUI
import Observation

/// What fills the window beside the list of chats.
enum Screen: Hashable {
    case chat(String)
    /// Making a silicon; with `resume`, finishing one that was made and never deployed.
    case newSilicon(resume: String?)
    /// A silicon's own settings, at one of their parts.
    case silicon(String, SiliconPart)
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

enum SiliconPart: String, Hashable, CaseIterable, Identifiable {
    case general, dna, models, apps, computer, interface, logs, info
    var id: String { rawValue }
}

/// What the column to the right of a chat shows.
enum Beside: Hashable { case info, pins, files, search }

/// What comes up over the window.
enum Over: Hashable, Identifiable {
    case newChat, newGroup, requests, hidden, quick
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
        over = nil
        guard s != page else { return }
        if let page { before.append(page); if before.count > 60 { before.removeFirst() } }
        after = []
        set(s)
    }

    /// Another part of the page that is open: the way back leads to what was before it, not through each part.
    func swap(_ s: Screen) { set(s) }

    func openChat(_ key: String) { go(.chat(key)) }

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
    }

    func reset() { page = nil; before = []; after = []; over = nil; beside = nil }

    private func set(_ s: Screen) { page = s }

    /// The chat above or below the open one in the list (⌥⌘↑ and ⌥⌘↓).
    func step(_ by: Int, in keys: [String]) {
        guard !keys.isEmpty else { return }
        let at = page?.chatKey.flatMap { keys.firstIndex(of: $0) }
        let next = at.map { min(max(0, $0 + by), keys.count - 1) } ?? (by > 0 ? 0 : keys.count - 1)
        if let item = Beetle.repo.item(keys[next]) { open(item) }
    }
}

/// A line that comes up from the bottom for a moment; with a way to ask again when that may help.
@MainActor
@Observable
final class Toast {
    static let shared = Toast()
    private(set) var text: String?
    private(set) var again: (() -> Void)?
    @ObservationIgnored private var hide: Task<Void, Never>?

    private(set) var label = "Try again"

    /// `label`: what the button says, when it is not to try the same again.
    static func show(_ text: String, label: String = "Try again", again: (() -> Void)? = nil) { shared.show(text, label: label, again: again) }

    func show(_ text: String, label: String = "Try again", again: (() -> Void)? = nil) {
        self.label = label
        hide?.cancel()
        withAnimation(.snappy(duration: 0.25)) { self.text = text; self.again = again }
        hide = Task {
            try? await Task.sleep(nanoseconds: UInt64((again == nil ? min(5.0, 2.0 + Double(text.count) * 0.04) : 7) * 1_000_000_000))
            if !Task.isCancelled { close() }
        }
    }

    func close() { withAnimation(.easeOut(duration: 0.25)) { text = nil; again = nil } }
}
