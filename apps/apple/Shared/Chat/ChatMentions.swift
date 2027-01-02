import Foundation
import Observation

/// Who can be mentioned: the carbon's contacts and everyone in their list of chats
/// (GET /api/people/mentions), and what each id met in a message is called in their own contacts.
/// A mention is always sent as the id; the name is only how this carbon sees it.
@MainActor
@Observable
final class Mentions {
    private static let each = Each { Mentions() }
    static var shared: Mentions { each.now }
    @ObservationIgnored private let api = Beetle.api
    @ObservationIgnored private let repo = Beetle.repo

    /// By id, as last heard. A name that is not known yet is asked for once.
    private(set) var known: [String: Who] = [:]
    /// Changes when an id got a name: what is drawn with names is drawn again.
    private(set) var stamp = 0
    @ObservationIgnored private var asked: Set<String> = []
    /// An older Beetle has only the search among contacts.
    @ObservationIgnored private var older = false


    func who(_ id: String) -> Who? { known[id] }

    /// Everyone whose name or id has `q` in it.
    func find(_ q: String) async -> [Who]? {
        if !older {
            do {
                let list = Self.named(try await api.get(FindPaths.mentions(q)))
                learn(list)
                return list
            } catch {
                guard (error as? ApiError)?.absent == true else { return nil }
                older = true
            }
        }
        guard repo.features.people else { return nil }
        let name = q.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false).last.map(String.init) ?? q
        guard let list = try? await api.get("/api/people/search?q=\(name.enc)").list("items", Who.init) else { return nil }
        learn(list)
        return list
    }

    /// Someone the carbon saved, or a silicon of theirs, goes by that name; anyone else by their id.
    nonisolated static func named(_ j: JSON) -> [Who] {
        j["items"].array.compactMap { p in
            var w = Who(p)
            if w.id.isEmpty { return nil }
            if !p.b("saved"), !p.b("mine") { w.name = "" }
            return w
        }
    }

    func learn(_ list: [Who]) {
        var next = known
        for w in list where !w.name.isBlank && w.name != w.id { next[w.id] = w }
        guard next != known else { return }
        known = next
        stamp += 1
    }

    private static let inWords = ChatRx("(^|[\\s(>])@((?:c|si):[a-z0-9](?:[a-z0-9_.-]*[a-z0-9_])?)(?![\\p{L}\\p{N}_])")

    /// The ids a message's words name.
    static func ids(in text: String) -> [String] {
        guard text.contains("@") else { return [] }
        let ns = text as NSString
        return inWords.all(text).map { ns.substring(with: $0.range(at: 2)) }
    }

    /// The words with everybody they name by the name they have here. An id without one stays an id.
    static func said(_ text: String, _ names: (String) -> Who?) -> String {
        guard text.contains("@") else { return text }
        return inWords.replace(text) { m in "\(m[1])@\(names(m[2])?.name.nilIfBlank ?? m[2])" }
    }

    /// Ids nobody here has a name for are asked about, once each: a contact's saved name is shown
    /// where their id was written, and an id that is no contact stays an id.
    func resolve(_ ids: Set<String>) {
        guard !older else { return }
        let new = ids.filter { known[$0] == nil && !asked.contains($0) }.prefix(20)
        guard !new.isEmpty else { return }
        asked.formUnion(new)
        Task {
            for id in new {
                guard !older, let list = await find(id) else { asked.remove(id); return }
                _ = list
            }
        }
    }

    func forget() { known = [:]; asked = []; older = false; stamp += 1 }
}
