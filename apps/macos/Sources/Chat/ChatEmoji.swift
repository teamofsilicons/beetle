import SwiftUI
import Observation

// Every emoji, for the picker; and Silicon DM's custom ones (":name:" with a picture), which are
// drawn as their pictures in reactions and in a message's words.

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
/// names and words they are found by. The Mac draws them in its own emoji.
struct EmojiSet {
    var categories: [String]
    var items: [EmojiItem]
    /// Each category that has any, with its emoji, in the file's order.
    var byCategory: [(name: String, items: [EmojiItem])]

    init?(_ j: JSON) {
        categories = j.strings("categories")
        items = j["items"].array.compactMap { row in
            let r = row.array
            guard r.count >= 4, let e = r[0].string, !e.isEmpty else { return nil }
            return EmojiItem(emoji: e, about: r[1].string ?? "", names: r[2].array.compactMap(\.string), category: r[3].int ?? 0, tags: r.count > 4 ? r[4].array.compactMap(\.string) : [])
        }
        if items.isEmpty { return nil }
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

/// The emoji, fetched from Beetle once; and the carbon's own custom ones, asked for each time the picker opens.
@MainActor @Observable
final class ChatEmojiStore {
    static let shared = ChatEmojiStore()

    private(set) var set: EmojiSet?
    private(set) var failed = false
    private(set) var own: [CustomEmoji] = []
    @ObservationIgnored private var loading = false

    func load() async {
        async let mine = try? Api.shared.get("/api/emoji/custom")
        if set == nil, !loading {
            loading = true
            failed = false
            if let (data, res) = try? await Api.shared.data("/vendor/emoji/emoji.json"), (res as? HTTPURLResponse)?.statusCode == 200, let got = JSON.parse(data).flatMap(EmojiSet.init) {
                set = got
            } else {
                failed = true
            }
            loading = false
        }
        own = (await mine)?["items"].array.compactMap(CustomEmoji.init) ?? []
    }

    func forget() { own = [] }

    /// The carbon's own whose name has `q` in it.
    func mine(_ q: String) -> [CustomEmoji] {
        let want = q.lowercased().map { $0.isLetter || $0.isNumber ? $0 : "_" }
        return own.filter { $0.name.lowercased().contains(String(want)) }
    }
}

// ---------- custom emoji in a message's words ----------

enum ChatEmojiText {
    private static let name = ChatRx(":[A-Za-z0-9_]{2,32}:")
    private static let lone = ChatRx("^\\s*(?::[A-Za-z0-9_]{2,32}:\\s*){1,3}$")

    enum Part: Hashable {
        case text(String)
        /// A custom emoji, by its name as the sender has it (lower case).
        case emoji(String)
    }

    /// The words cut at each ":name:" that is one of `known` (names in lower case); every other
    /// ":word:" stays as written.
    static func parts(_ text: String, known: Set<String>) -> [Part] {
        if known.isEmpty || !text.contains(":") { return [.text(text)] }
        let ns = text as NSString
        var out: [Part] = []
        var at = 0
        for m in name.all(text) {
            let key = ns.substring(with: NSRange(location: m.range.location + 1, length: m.range.length - 2)).lowercased()
            guard known.contains(key) else { continue }
            if m.range.location > at { out.append(.text(ns.substring(with: NSRange(location: at, length: m.range.location - at)))) }
            out.append(.emoji(key))
            at = m.range.location + m.range.length
        }
        if at < ns.length { out.append(.text(ns.substring(from: at))) }
        return out
    }

    /// A message that is one to three custom emoji and nothing else: those, to be drawn big.
    static func only(_ text: String, emojis: [CustomEmoji]) -> [CustomEmoji]? {
        guard !emojis.isEmpty, lone.test(text) else { return nil }
        let by = Dictionary(emojis.map { ($0.name.lowercased(), $0) }, uniquingKeysWith: { a, _ in a })
        var out: [CustomEmoji] = []
        for p in parts(text, known: Set(by.keys)) {
            switch p {
            case .emoji(let n): if let e = by[n] { out.append(e) }
            case .text(let t): if !t.isBlank { return nil }
            }
        }
        return out.isEmpty ? nil : out
    }
}

extension Entry {
    /// Its custom emoji's pictures, by name in lower case.
    var emojiPictures: [String: String] {
        emojis.isEmpty ? [:] : Dictionary(emojis.map { ($0.name.lowercased(), $0.image) }, uniquingKeysWith: { a, _ in a })
    }
}

/// Custom emoji's pictures at the size of the words they sit in. One that is not here yet is
/// fetched, and whoever drew its name in its place draws again when it is.
@MainActor @Observable
final class ChatEmojiPics {
    static let shared = ChatEmojiPics()

    private(set) var stamp = 0
    @ObservationIgnored private var kept: [String: NSImage] = [:]
    @ObservationIgnored private var asked: Set<String> = []

    func picture(_ url: String, side: CGFloat) -> NSImage? {
        let key = "\(url)#\(Int(side.rounded()))"
        if let hit = kept[key] { return hit }
        _ = stamp
        if asked.insert(key).inserted {
            Task {
                guard let got = await Pictures.shared.image(url, pixels: side * 3) else { return }
                let img = got
                let fit = min(side / max(1, img.size.width), side / max(1, img.size.height))
                let size = CGSize(width: img.size.width * fit, height: img.size.height * fit)
                kept[key] = NSImage(size: NSSize(width: side, height: side), flipped: false) { _ in
                    img.draw(in: NSRect(x: (side - size.width) / 2, y: (side - size.height) / 2, width: size.width, height: size.height))
                    return true
                }
                stamp += 1
            }
        }
        return nil
    }
}
