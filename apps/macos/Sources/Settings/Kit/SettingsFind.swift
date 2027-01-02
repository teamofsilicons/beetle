import Foundation

/// A setting that can be looked for: its name, the line under it, other words people look for it by, and where it is.
struct SettingThing: Identifiable, Hashable {
    var title: String
    var about = ""
    var words = ""
    var spot: SettingsSpot
    /// Its row there.
    var at: String?
    var id: String { "\(spot)\(at ?? "")\(title)" }
    var place: String {
        if case .silicon? = spot.inside { return MacSection.silicons.label }
        return spot.section.label
    }
}

/// Finding a setting by its words, as on the web (web/hub-find.js): every word has to be somewhere in it, and a hit in its
/// name comes before one in its line, its section or its other words.
enum SettingsFind {
    private static func plain(_ s: String) -> String { s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil).lowercased() }
    private static func split(_ s: String) -> [String] { plain(s).components(separatedBy: CharacterSet.alphanumerics.inverted).filter { !$0.isEmpty } }

    /// The start of a word counts more than the middle of one.
    private static func fit(_ q: String, _ text: String) -> Int {
        let words = split(text)
        if words.contains(q) { return 3 }
        if words.contains(where: { $0.hasPrefix(q) }) { return 2 }
        return q.count > 2 && plain(text).contains(q) ? 1 : 0
    }

    static func score(_ query: String, _ t: SettingThing) -> Int {
        let qs = split(query)
        guard !qs.isEmpty else { return 0 }
        var sum = 0
        for q in qs {
            let best = max(fit(q, t.title) * 10, fit(q, t.words) * 6, fit(q, t.place) * 3, fit(q, t.about) * 2)
            guard best > 0 else { return 0 }
            sum += best
        }
        return plain(t.title).hasPrefix(plain(query).trimmingCharacters(in: .whitespaces)) ? sum + 15 : sum
    }

    static func find(_ query: String, in things: [SettingThing], most: Int = 24) -> [SettingThing] {
        things.enumerated().map { (i: $0.offset, t: $0.element, n: score(query, $0.element)) }.filter { $0.n > 0 }
            .sorted { ($1.n, $0.i) < ($0.n, $1.i) }.prefix(most).map(\.t)
    }
}
