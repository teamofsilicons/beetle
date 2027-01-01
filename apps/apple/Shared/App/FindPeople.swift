import Foundation

/// People and silicons to choose from: by name, or one by its whole id ("c:ana", "si:scout"). Nothing typed: those they know.
enum FindPeople {
    @MainActor static func search(_ q: String) async -> [Who] {
        let v = q.trimmingCharacters(in: .whitespaces)
        let people = ((try? await Beetle.api.get("/api/people/search?q=\(v.enc)"))?.list("items", Who.init)) ?? []
        var exact: Who?
        if v.lowercased().wholeMatch(of: #/(c|si):[a-z0-9][a-z0-9_.-]{0,62}/#) != nil {
            exact = (try? await Beetle.api.get("/api/people/lookup?q=\(v.lowercased().enc)"))?.opt("account", Who.init)
        }
        var seen = Set<String>()
        return ((exact.map { [$0] } ?? []) + people).filter { !$0.me && seen.insert($0.id).inserted }
    }
}
