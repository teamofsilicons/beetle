import Foundation

// What the apps keep of the chats on this device, as those who use it see it: the chat pages read from it and write to
// it, the search index follows its changes, and Storage in the settings shows what each part takes up.

/// A message, wherever it is.
struct ArchiveID: Hashable, Sendable {
    /// The chat's key (`s:<handle>`, `c:<conversation>`).
    var chat: String
    var id: String
}

/// A message that came, was changed or is gone.
struct ArchiveChange: Sendable {
    var id: ArchiveID
    /// When it was written.
    var at: Date?
    var mine: Bool
    /// Its words as they are now, what was said in a voice note included; nil when the message is gone.
    var text: String?
    /// Grows with every change. Whoever follows the changes keeps the last one it has dealt with.
    var stamp: Int64
}

/// Every chat's messages on this device, for whoever is signed in. Signing out leaves nothing of it.
protocol Archive: Sendable {
    func put(_ chat: String, _ entries: [Entry]) async
    func drop(_ chat: String, _ ids: [String]) async
    /// The chat was removed: all of it goes.
    func forget(_ chat: String) async

    /// Oldest first, as a thread is read.
    func newest(_ chat: String, _ limit: Int) async -> [Entry]
    func before(_ chat: String, _ id: String, _ limit: Int) async -> [Entry]
    /// The message and those around it; empty when it isn't here.
    func around(_ chat: String, _ id: String, _ limit: Int) async -> [Entry]
    func messages(_ ids: [ArchiveID]) async -> [ArchiveID: Entry]

    /// What changed after `stamp`, in the order it did. A message changed twice is told once, as it is now.
    func changes(after stamp: Int64, limit: Int) async -> [ArchiveChange]
    /// Something changed. Says so at most a few times a second.
    func news() -> AsyncStream<Void>
}

/// Something that takes up room on this device and can be cleared (Settings, Storage).
struct StoragePart: Sendable, Identifiable {
    var id: String
    var name: String
    /// One short line: what it is for, and what happens when it is cleared.
    var note: String
    var size: @Sendable () async -> Int64
    var clear: @Sendable () async -> Void
}

/// Each part is put here by whoever keeps it, as the app starts.
@MainActor
enum StorageParts {
    private(set) static var all: [StoragePart] = []
    static func add(_ p: StoragePart) { all.removeAll { $0.id == p.id }; all.append(p) }
}
