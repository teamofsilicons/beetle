import Foundation

/// How big the words in the chats are, by the names every Beetle has for it.
enum ChatSize: String, CaseIterable {
    case small, usual, large, larger
    var label: String { rawValue.capitalized }
    /// To the size they usually have.
    var by: CGFloat { switch self { case .small: return 0.9; case .usual: return 1; case .large: return 17 / 15; case .larger: return 19 / 15 } }

    /// Read at every word that is set, so it is kept at hand.
    nonisolated(unsafe) static private(set) var now = Prefs.shared.chatSize
    @MainActor static func keep(_ s: ChatSize) { Prefs.shared.chatSize = s; now = s }
}

extension Prefs {
    var chatSize: ChatSize { get { d.string(forKey: "chat_size").flatMap(ChatSize.init) ?? .usual } set { d.set(newValue.rawValue, forKey: "chat_size") } }
}
