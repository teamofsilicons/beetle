import Foundation
import UIKit

// ":smi" while typing lists the emoji that fit; ":smile:" becomes 😄 (web/tab/tab.js colonWord,
// exactEmoji). A colon inside a word is only a colon: 10:30, http://, si:ana.

enum ChatEmojiWord {
    private static let open = ChatRx("(^|[\\s(]):([A-Za-z0-9_+-]{2,32})$")
    private static let whole = ChatRx("(^|[\\s(]):([A-Za-z0-9_+-]{1,40}):$")
    private static let first = ChatRx("(^|[\\s(]):$")

    /// The words right before the caret are all that count, however long the message is.
    private static func tail(_ before: String) -> (NSString, Int) {
        let ns = before as NSString
        let from = max(0, ns.length - 64)
        return (ns.substring(from: from) as NSString, from)
    }

    private static func found(_ rx: ChatRx, _ before: String) -> (name: String, start: Int)? {
        let (ns, from) = tail(before)
        guard let m = rx.first(ns as String) else { return nil }
        let r = m.range(at: 2)
        return (ns.substring(with: r).lowercased(), from + r.location - 1)
    }

    /// ":smi": what is looked for, and where its colon is.
    static func typing(_ before: String) -> (name: String, start: Int)? { found(open, before) }
    /// ":smile:", written in full.
    static func full(_ before: String) -> (name: String, start: Int)? { found(whole, before) }
    /// A colon that may begin one.
    static func begins(_ before: String) -> Bool { let (ns, _) = tail(before); return first.test(ns as String) }
}

extension EmojiSet {
    /// The emoji for ":q", each with the name it goes by there. Best first: the whole name, a name that
    /// starts with it (the shorter the nearer), a tag that is it, a tag that starts with it, then the rest.
    func named(_ q: String, most: Int = 8) -> [(emoji: String, name: String)] {
        let q = q.lowercased(), words = q.replacingOccurrences(of: "_", with: " ")
        guard !q.isEmpty else { return [] }
        var hits: [(rank: Int, near: Int, at: Int, name: String)] = []
        for (i, item) in items.enumerated() {
            guard let first = item.names.first else { continue }
            if item.names.contains(q) { hits.append((0, 0, i, q)) }
            else if let n = item.names.filter({ $0.hasPrefix(q) }).min(by: { $0.count < $1.count }) { hits.append((1, n.count, i, n)) }
            else if item.tags.contains(words) { hits.append((2, 0, i, first)) }
            else if item.tags.contains(where: { $0.hasPrefix(words) }) { hits.append((3, 0, i, first)) }
            else if let n = item.names.first(where: { $0.contains(q) }) { hits.append((4, 0, i, n)) }
            else if item.about.lowercased().contains(words) || item.tags.contains(where: { $0.contains(words) }) { hits.append((4, 0, i, first)) }
        }
        return hits.sorted { ($0.rank, $0.near, $0.at) < ($1.rank, $1.near, $1.at) }.prefix(most).map { (items[$0.at].emoji, $0.name) }
    }
}

/// What a real keyboard does with the list over the box.
enum ChatListKey: Equatable {
    case up, down, take, tab, leave, close

    init?(_ code: UIKeyboardHIDUsage, _ mods: UIKeyModifierFlags) {
        switch code {
        case .keyboardUpArrow where mods.isEmpty: self = .up
        case .keyboardDownArrow where mods.isEmpty: self = .down
        case .keyboardReturnOrEnter where mods.isEmpty, .keypadEnter where mods.isEmpty: self = .take
        case .keyboardTab where mods.isEmpty: self = .tab
        case .keyboardTab where mods == .shift: self = .leave
        case .keyboardEscape where mods.isEmpty: self = .close
        default: return nil
        }
    }
}
