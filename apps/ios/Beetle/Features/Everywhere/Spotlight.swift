import CoreSpotlight
import UIKit
import UniformTypeIdentifiers

/// The carbon's chats in the phone's own search, by name: never what is said in them.
@MainActor
enum Spotlight {
    private static let domain = "chats"
    private static var last: [String] = []
    private static var job: Task<Void, Never>?

    static func save(_ all: [RailItem]) {
        guard CSSearchableIndex.isIndexingAvailable() else { return }
        let items = all.filter { !$0.unfinished && !$0.request && !$0.title.isBlank }
        let now = items.map { "\($0.key)|\($0.title)" }
        guard now != last else { return }
        last = now
        let entries = items.map { ($0.key, $0.title, $0.isSilicon ? "Silicon" : $0.isGroup ? "Group" : "Chat", $0.isSilicon ? $0.who.creature : nil) }
        job?.cancel()
        job = Task.detached(priority: .utility) {
            let index = CSSearchableIndex.default()
            try? await index.deleteSearchableItems(withDomainIdentifiers: ["chats"])
            if Task.isCancelled { return }
            try? await index.indexSearchableItems(entries.map { key, title, kind, seed in
                let a = CSSearchableItemAttributeSet(contentType: .contact)
                a.title = title
                a.displayName = title
                a.contentDescription = "\(kind) in Beetle"
                a.thumbnailData = seed.flatMap { Creature.image($0, side: 60, face: true, round: true).pngData() }
                return CSSearchableItem(uniqueIdentifier: key, domainIdentifier: "chats", attributeSet: a)
            })
        }
    }

    static func clear() {
        job?.cancel()
        last = []
        CSSearchableIndex.default().deleteSearchableItems(withDomainIdentifiers: [domain], completionHandler: nil)
    }

    /// The chat a search result was tapped for.
    nonisolated static func key(_ a: NSUserActivity) -> String? {
        a.activityType == CSSearchableItemActionType ? a.userInfo?[CSSearchableItemActivityIdentifier] as? String : nil
    }
}
