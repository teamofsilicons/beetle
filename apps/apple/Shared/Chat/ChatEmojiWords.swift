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
/// names they go by, and what finds them (EmojiFinder.swift). Each device draws them in its own emoji.
struct EmojiSet {
    var categories: [String]
    var items: [EmojiItem]
    /// Each category that has any, with its emoji, in the file's order.
    var byCategory: [(name: String, items: [EmojiItem])]
    /// By each name it goes by; the first with that name.
    private(set) var exact: [String: String] = [:]
    private var finder: EmojiFinder?

    init?(_ j: JSON, _ finder: EmojiFinder? = nil) {
        self.finder = finder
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

    /// The emoji `q` finds, by name and by what it means.
    func search(_ q: String, most: Int = 64) -> [EmojiItem] { (finder?.find(q, most: most) ?? []).map { items[$0] } }
}

// ---------- ":smile" ----------

// ":smi" while typing shows the emoji that fit; ":smile:" becomes 😄 (web/tab/tab.js colonWord,
// exactEmoji). A colon inside a word is only a colon: 10:30, http://, si:ana.

enum ChatEmojiWord {
    private static let open = ChatRx("(^|[\\s(]):([A-Za-z0-9_+-]{2,32}(?: [A-Za-z0-9_+-]+){0,3})$")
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

    /// ":smi": what is looked for, and where its colon is. Up to four words: whether they are a phrase
    /// (":ship it") or a sentence that goes on, `EmojiSet.named` knows.
    static func typing(_ before: String) -> (name: String, start: Int)? { found(open, before) }
    /// ":smile:", written in full.
    static func full(_ before: String) -> (name: String, start: Int)? { found(whole, before) }
    /// A colon that may begin one.
    static func begins(_ before: String) -> Bool { let (ns, _) = tail(before); return first.test(ns as String) }
    /// In a word that begins with ":", "@" or "/".
    static func special(_ before: String) -> Bool { let (ns, _) = tail(before); return sign.test(ns as String) }
}

extension EmojiItem {
    /// The name shown with it for ":q": the one that was typed, or begun (the shortest); else its first.
    func name(for q: String) -> String {
        let k = EmojiFinder.key(q)
        return names.first { EmojiFinder.key($0) == k } ?? names.filter { EmojiFinder.key($0).hasPrefix(k) }.min { $0.count < $1.count } ?? names.first ?? emoji
    }
}

extension EmojiSet {
    /// The emoji for ":q", best first, each with the name it goes by there. Words after a space belong to it only
    /// while they may be a name or a phrase (":ship it"); past that it is a sentence, and nothing is offered.
    func named(_ q: String, most: Int = 40) -> [(emoji: String, name: String)] {
        if q.contains(" "), finder?.begins(q) != true { return [] }
        return search(q, most: most).map { ($0.emoji, $0.name(for: q)) }
    }

    /// As the app has it, read from its own files: the same ones the web has.
    static func bundled(in bundle: Bundle = .main) -> EmojiSet? {
        func file(_ ext: String) -> Data? { bundle.url(forResource: "emoji", withExtension: ext).flatMap { try? Data(contentsOf: $0) } }
        guard let list = file("json").flatMap({ JSON.parse($0) }), let found = file("find") else { return nil }
        return EmojiSet(list, EmojiFinder(found))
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
