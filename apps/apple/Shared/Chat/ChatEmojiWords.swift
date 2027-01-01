import Foundation

// ---------- every emoji ----------

struct EmojiItem: Hashable, Identifiable {
    var emoji: String
    var about: String
    var names: [String]
    var category: Int
    var tags: [String]

    var id: String { emoji }
    /// What VoiceOver calls it.
    var spoken: String { about.isEmpty ? (names.first ?? emoji).replacingOccurrences(of: "_", with: " ") : about }
}

/// Every emoji, as Beetle's web pages have them (web/vendor/emoji/emoji.json): by category, with the
/// names and words they are found by. Each device draws them in its own emoji.
struct EmojiSet {
    var categories: [String]
    var items: [EmojiItem]
    /// Each category that has any, with its emoji, in the file's order.
    var byCategory: [(name: String, items: [EmojiItem])]
    /// By each name it goes by; the first with that name.
    private(set) var exact: [String: String] = [:]

    init?(_ j: JSON) {
        categories = j.strings("categories")
        items = j["items"].array.compactMap { row in
            let r = row.array
            guard r.count >= 4, let e = r[0].string, !e.isEmpty else { return nil }
            return EmojiItem(emoji: e, about: r[1].string ?? "", names: r[2].array.compactMap(\.string), category: r[3].int ?? 0, tags: r.count > 4 ? r[4].array.compactMap(\.string) : [])
        }
        if items.isEmpty { return nil }
        for item in items { for n in item.names where exact[n] == nil { exact[n] = item.emoji } }
        let all = items
        byCategory = categories.enumerated().map { i, name in (name, all.filter { $0.category == i }) }.filter { !$0.items.isEmpty }
    }

    /// The emoji `q` finds: every word of it somewhere in an emoji's name, description or tags.
    /// Those whose name starts with it come first, then the rest in the file's order.
    func search(_ q: String, most: Int = 64) -> [EmojiItem] {
        let words = q.lowercased().split(whereSeparator: { !$0.isLetter && !$0.isNumber }).map(String.init)
        if words.isEmpty { return [] }
        let whole = words.joined(separator: "_")
        var first: [EmojiItem] = [], rest: [EmojiItem] = []
        for item in items {
            let hay = (item.names + item.tags + [item.about]).joined(separator: " ").lowercased().replacingOccurrences(of: "_", with: " ")
            guard words.allSatisfy({ hay.contains($0) }) else { continue }
            if item.names.contains(where: { $0.hasPrefix(whole) }) { first.append(item) } else { rest.append(item) }
        }
        return Array((first + rest).prefix(most))
    }
}

// ---------- ":smile" ----------

// ":smi" while typing lists the emoji that fit; ":smile:" becomes 😄 (web/tab/tab.js colonWord,
// exactEmoji). A colon inside a word is only a colon: 10:30, http://, si:ana.

enum ChatEmojiWord {
    private static let open = ChatRx("(^|[\\s(]):([A-Za-z0-9_+-]{2,32})$")
    private static let whole = ChatRx("(^|[\\s(]):([A-Za-z0-9_+-]{1,40}):$")
    private static let first = ChatRx("(^|[\\s(]):$")
    private static let sign = ChatRx("(^|[\\s(])[:@/]\\S*$")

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
    /// In a word that begins with ":", "@" or "/".
    static func special(_ before: String) -> Bool { let (ns, _) = tail(before); return sign.test(ns as String) }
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

// ---------- the picker ----------

/// What there is to add to a message beside words, in one picker: each a tab.
enum ChatKind: String, CaseIterable, Hashable {
    case emoji, gif, sticker

    var label: String {
        switch self {
        case .emoji: return "Emoji"
        case .gif: return "GIFs"
        case .sticker: return "Stickers"
        }
    }

    /// Those Beetle offers, and the silicon's page doesn't hide.
    static func offered(gifs: Bool, stickers: Bool, hides: (String) -> Bool) -> [ChatKind] {
        allCases.filter {
            switch $0 {
            case .emoji: return !hides("emoji")
            case .gif: return gifs && !hides("gif")
            case .sticker: return stickers && !hides("gif")
            }
        }
    }

    /// Which one is shown first: the one asked for, or where it was left.
    static func opening(_ asked: ChatKind?, left: String, of all: [ChatKind]) -> ChatKind? {
        if let asked, all.contains(asked) { return asked }
        if let k = ChatKind(rawValue: left), all.contains(k) { return k }
        return all.first
    }
}
