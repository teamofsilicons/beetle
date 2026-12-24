import SwiftUI
import Observation

/// What the share sheet handed Beetle, until it is in a chat's composer, ready to send: never sent
/// by itself, so the carbon can add a word or take something out first.
@MainActor
@Observable
final class Sharing {
    static let shared = Sharing()
    private(set) var pending: SharedItems?
    @ObservationIgnored private var forKey: String?

    /// Shared, to go to `key`'s chat (nil: the carbon picks the chat on the "Send to…" page).
    func hold(_ items: SharedItems, key: String?) { pending = items; forKey = key }

    func aimAt(_ key: String) { forKey = key }

    /// The chat `key` opened: what was shared for it goes into its composer.
    func take(_ key: String) -> SharedItems? {
        guard let p = pending, forKey == key else { return nil }
        pending = nil; forKey = nil
        return p
    }

    func drop() { pending = nil; forKey = nil; SharedBox.clear() }
}
