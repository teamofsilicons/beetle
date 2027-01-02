import Foundation

// Pinned messages, a chat's files and links, and finding messages: what Beetle answers for them
// (GET {base}/pins, /shared, /search and /api/search). Nothing here draws, so the Mac app can take it as it is.

/// Who pinned a message, and when.
struct PinMark: Hashable, Sendable {
    var by: Who?
    var at: String?

    init(by: Who? = nil, at: String? = nil) { self.by = by; self.at = at }
    init(_ j: JSON) {
        by = j.opt("by", Who.init) ?? j.so("by").map { Who(id: $0) }
        at = j.so("at")
    }
    var json: JSON { .of(["by": by?.json, "at": at]) }
}

/// A page of messages, newest first, and what asks for the page after it (nil at the end).
struct EntryPage: Hashable, Sendable {
    var items: [Entry] = []
    var older: String?

    init(items: [Entry] = [], older: String? = nil) { self.items = items; self.older = older }
    init(_ j: JSON) {
        items = j.list("items", Entry.init).filter { !$0.id.isEmpty }
        older = j.so("older")?.nilIfBlank
    }

    /// The next page put under this one, none twice. The same place again would never end: taken as the end.
    func adding(_ next: EntryPage) -> EntryPage {
        var seen = Set(items.map(\.id))
        return EntryPage(items: items + next.items.filter { seen.insert($0.id).inserted }, older: next.older == older ? nil : next.older)
    }
}

/// The words around what was looked for, and where that is in them (counted in UTF-16).
struct FoundWords: Hashable, Sendable {
    var text = ""
    var at: [Range<Int>] = []
}

/// A message found in some chat.
struct FoundMessage: Hashable, Sendable, Identifiable {
    var key = ""
    var title = ""
    var kind: String?
    /// Whose chat it is, for one that is not in the list here.
    var who = Who()
    var entry = Entry()
    /// What a list shows of it, made ready away from the main thread.
    var line = FoundWords()
    var id: String { key + "|" + entry.id }

    init(key: String, entry: Entry, line: FoundWords = FoundWords()) { self.key = key; self.entry = entry; self.line = line }
    init(_ j: JSON) {
        who = Who(j["chat"])
        if who.name.isBlank { who.name = j["chat"].s("title") }
        key = j["chat"].s("key"); title = j["chat"].s("title"); kind = j["chat"].so("kind"); entry = Entry(j["entry"])
    }
}

struct FoundPage: Hashable, Sendable {
    var items: [FoundMessage] = []
    var older: String?

    init(items: [FoundMessage] = [], older: String? = nil) { self.items = items; self.older = older }
    init(_ j: JSON) {
        items = j.list("items", FoundMessage.init).filter { !$0.key.isEmpty && !$0.entry.id.isEmpty }
        older = j.so("older")?.nilIfBlank
    }

    func adding(_ next: FoundPage) -> FoundPage {
        var seen = Set(items.map(\.id))
        return FoundPage(items: items + next.items.filter { seen.insert($0.id).inserted }, older: next.older == older ? nil : next.older)
    }
}

/// What of a chat's files to list.
enum SharedKind: String, CaseIterable, Sendable {
    case all, files, audio, links
    var label: String { switch self { case .all: return "All"; case .files: return "Files"; case .audio: return "Audio"; case .links: return "Links" } }
}

/// Where these are asked for. `base` is the chat's own (`chatPath`).
enum FindPaths {
    static func pin(_ base: String, _ code: String) -> String { "\(base)/chat/messages/\(code.enc)/pin" }
    static func pins(_ base: String, before: String? = nil) -> String { "\(base)/chat/pins" + ask([("before", before)]) }
    static func shared(_ base: String, _ kind: SharedKind, before: String? = nil) -> String { "\(base)/chat/shared" + ask([("kind", kind.rawValue), ("before", before)]) }
    static func search(_ base: String, _ q: String, before: String? = nil) -> String { "\(base)/chat/search" + ask([("q", q), ("before", before)]) }
    static func everywhere(_ q: String, before: String? = nil) -> String { "/api/search" + ask([("q", q), ("before", before)]) }
    static func mentions(_ q: String) -> String { "/api/people/mentions" + ask([("q", q)]) }

    private static func ask(_ pairs: [(String, String?)]) -> String {
        let said = pairs.compactMap { k, v in v.map { "\(k)=\($0.enc)" } }
        return said.isEmpty ? "" : "?" + said.joined(separator: "&")
    }
}

/// A chat's pinned messages, newest pin first, kept right as news of them comes.
enum Pins {
    static func sorted(_ list: [Entry]) -> [Entry] {
        list.sorted { ($0.pinned?.at ?? "", $0.at ?? "") > ($1.pinned?.at ?? "", $1.at ?? "") }
    }

    /// A message as it is now: among the pinned ones when it is pinned, out of them when it is not.
    static func took(_ e: Entry, _ list: [Entry]) -> [Entry] {
        var out = list.filter { $0.id != e.id }
        if e.pinned != nil { out.append(e) } else if out.count == list.count { return list }
        return sorted(out)
    }
}

extension ApiError {
    /// No connection, or Beetle busy: the same thing asked again may well go.
    var soft: Bool { offline || status >= 500 || status == 429 }
    /// This Beetle does not have what was asked for yet.
    var absent: Bool { status == 404 }
}

extension Api {
    /// Something the carbon did, already shown as done: asked for quietly a few times while there is
    /// no connection or Beetle is busy, so only a real failure is ever said. Only for what may
    /// arrive twice and mean the same (a pin, a reaction, an edit, a delete).
    static func settling<T>(_ times: Int = 4, wait: UInt64 = 1_200_000_000, _ block: () async throws -> T) async throws -> T {
        var n = 0
        while true {
            do { return try await block() } catch {
                n += 1
                guard let e = error as? ApiError, e.soft, n < times else { throw error }
                try await Task.sleep(nanoseconds: wait * UInt64(n))
            }
        }
    }
}
