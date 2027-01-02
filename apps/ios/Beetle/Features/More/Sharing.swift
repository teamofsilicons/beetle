import SwiftUI
import Observation

/// What the share sheet handed Beetle, on its way into a chat's composer: never sent by itself, so
/// the carbon can add a word or take something out first.
///
/// The app looks in the share extension's box when it is opened by the extension (`beetle://share`),
/// when it starts and every time it comes on screen (`arrive`), so a share is taken however Beetle
/// was reached. Its files are moved into the app's own storage at once. A share that names a chat
/// (picked in the share sheet) goes straight into that chat's composer, whether that chat is open
/// already or not; one that names none waits here while the carbon picks a chat on "Send to…".
@MainActor
@Observable
final class Sharing {
    static let shared = Sharing()

    /// Shared, with no chat picked yet: what "Send to…" shows.
    private(set) var pending: SharedItems?

    /// Where a share goes once its chat is known, and how "Send to…" is shown (set otherwise by tests).
    @ObservationIgnored var deliver: (SharedItems, String) -> Void = { items, key in
        ChatModel.of(key).takeShared(items)
        Beetle.nav.openChat(key)
    }
    @ObservationIgnored var ask: () -> Void = { Beetle.nav.go(.shareTo) }
    /// Whether `key` is a chat things can be sent to now.
    @ObservationIgnored var known: (String) -> Bool = { key in
        guard let item = Beetle.repo.item(key) else { return false }
        return !item.unfinished && !item.request
    }
    @ObservationIgnored var keep: (URL, String) -> URL? = { ChatFiles.take($0, named: $1) }

    /// Takes every share that waits in the box. Answers whether there was any.
    @discardableResult
    func arrive() -> Bool {
        let got = SharedBox.takeAll(keep: keep)
        for items in got { took(items) }
        return !got.isEmpty
    }

    /// Opened on "Send to…" by the share sheet (or a link): what waits is taken; with nothing to
    /// send (taken a moment ago, as the app came on screen) nothing more happens.
    func opened() {
        if !arrive(), pending != nil { ask() }
    }

    /// One share. Naming a chat, it goes there with whatever still waited for a chat to be picked
    /// (nothing is sent until the carbon sends it); naming none, it joins what waits.
    func took(_ items: SharedItems) {
        guard !items.isEmpty else { return }
        // The chat picked in the share sheet may be in another account than the one in use.
        if let who = items.account.flatMap(SessionStore.shared.named) { Accounts.shared.during(who) {} }
        if let key = items.key, known(key) {
            let all = pending.map { $0.adding(items) } ?? items
            pending = nil
            deliver(all, key)
        } else {
            var all = pending.map { $0.adding(items) } ?? items
            all.key = nil; all.account = nil
            pending = all
            ask()
        }
    }

    /// The chats of another account to pick from: what was shared goes along.
    func look(in who: Owner) {
        guard who != Accounts.shared.now else { return }
        Accounts.shared.use(who)
        ask()
    }

    /// Something of the app's own to send in a chat (a link from the viewer, a photo taken for a
    /// silicon): to `key`'s chat, or the carbon picks one.
    func hold(_ items: SharedItems, key: String?) {
        var s = items
        s.key = key
        took(s)
    }

    /// The carbon picked a chat on "Send to…".
    func send(to key: String) {
        guard let p = pending else { return }
        pending = nil
        deliver(p, key)
    }

    /// "Send to…" was left without a chat picked: what was shared is let go, its files with it.
    func drop() {
        guard let p = pending else { return }
        pending = nil
        for f in p.files where f.at != nil { try? FileManager.default.removeItem(at: f.url) }
    }
}

/// Frequent recipients, with the most recent send breaking ties. Include a silicon and a person
/// up front when both are available. Unmessaged chats keep their list order.
enum ShareSuggestions {
    static func ranked(_ items: [RailItem], recent: [String]) -> [RailItem] {
        let sends = Dictionary(grouping: recent.prefix(50).enumerated(), by: \.element)
        let ranked = items.filter { !$0.key.isBlank && !$0.title.isBlank && !$0.request && !$0.unfinished }
            .sorted {
                let a = sends[$0.key] ?? [], b = sends[$1.key] ?? []
                return a.count == b.count ? (a.first?.offset ?? .max) < (b.first?.offset ?? .max) : a.count > b.count
            }
        let first = [ranked.first, ranked.first(where: \.isSilicon), ranked.first { $0.kind == "carbon" }].compactMap { $0 }
        var seen: Set<String> = []
        return Array((first + ranked).filter { seen.insert($0.key).inserted }.prefix(8))
    }
}
