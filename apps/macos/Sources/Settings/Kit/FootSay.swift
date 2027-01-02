import Foundation

/// What the panel at the foot of the chat list says (the same as the web's, web/foot-say.js).
enum FootSay {
    /// What stands in the way of their silicons thinking, in a few words.
    static func trouble(_ home: HomeView?, member: Bool) -> String? {
        guard member, let home, !home.ready || !home.live else { return nil }
        if !home.live { return "Home is offline" }
        return home.accounts.isEmpty ? "Set up your Home" : "Home is signed out"
    }

    /// Up to three: with more, the three nearest a limit, in the order they stand.
    static func nearest<Account>(_ all: [Account], most: Int = 3, left: (Account) -> Int?) -> [Account] {
        guard all.count > most else { return all }
        let some = Set(all.indices.sorted { (left(all[$0]) ?? 101, $0) < (left(all[$1]) ?? 101, $1) }.prefix(most))
        return all.indices.filter(some.contains).map { all[$0] }
    }
}
