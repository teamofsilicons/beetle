import Foundation

/// A place in Beetle as its web address names it ("/#/org/invites"), where a notification of an organization's leads.
enum WebPlace: Equatable {
    case chat(String)
    /// Who can use a silicon.
    case who(String)
    case org(OrgRoute)
    case settings([String])
    /// Signing in to another account.
    case addAccount
    /// The list of chats.
    case list

    /// From an address of this Beetle's, whole or without its host. nil: not a place the apps know.
    init?(_ address: String) {
        guard let at = address.range(of: "#/") else { return nil }
        let words = address[at.upperBound...].split(separator: "?", omittingEmptySubsequences: false)[0].split(separator: "/").map { String($0).removingPercentEncoding ?? String($0) }
        switch words.first {
        case nil: self = .list
        case "s": guard words.count > 1 else { return nil }; self = words.dropFirst(2) == ["settings", "who"] ? .who(words[1]) : .chat("s:\(words[1])")
        case "c": guard words.count > 1 else { return nil }; self = .chat("c:\(words[1])")
        case "org": guard words.count < 2 || OrgSection(rawValue: words[1]) != nil else { return nil }; self = .org(OrgRoute(path: Array(words.dropFirst())))
        case "settings": self = .settings(Array(words.dropFirst()))
        case "accounts": self = .addAccount
        default: return nil
        }
    }
}
