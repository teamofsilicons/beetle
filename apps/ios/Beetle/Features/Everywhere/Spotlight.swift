import CoreSpotlight
import UIKit
import UniformTypeIdentifiers

/// The carbon's chats in the phone's own search, by name: never what is said in them.
@MainActor
enum Spotlight {
    private static func domain(_ who: Owner?) -> String { NamedChat("chats", of: who).name }
    private static var last: [Owner?: [String]] = [:]
    private static var jobs: [Owner?: Task<Void, Never>] = [:]

    /// Each account's by itself. With several here, a chat says which it is in.
    static func save(_ all: [RailItem], of who: Owner?) {
        guard CSSearchableIndex.isIndexingAvailable() else { return }
        let items = all.filter { !$0.unfinished && !$0.request && !$0.title.isBlank }
        let place = Accounts.shared.says(who), domain = domain(who)
        let now = items.map { "\($0.key)|\($0.title)|\(place ?? "")" }
        guard now != last[who] else { return }
        last[who] = now
        let entries = items.map { (NamedChat($0.key, of: who).name, $0.title, $0.isSilicon ? "Silicon" : $0.isGroup ? "Group" : "Chat", $0.isSilicon ? $0.who.creature : nil) }
        jobs[who]?.cancel()
        jobs[who] = Task.detached(priority: .utility) {
            let index = CSSearchableIndex.default()
            try? await index.deleteSearchableItems(withDomainIdentifiers: [domain])
            if Task.isCancelled { return }
            try? await index.indexSearchableItems(entries.map { key, title, kind, seed in
                let a = CSSearchableItemAttributeSet(contentType: .contact)
                a.title = title
                a.displayName = title
                a.contentDescription = place.map { "\(kind) in \($0), in Beetle" } ?? "\(kind) in Beetle"
                a.thumbnailData = seed.flatMap { Creature.image($0, side: 60, face: true, round: true).pngData() }
                return CSSearchableItem(uniqueIdentifier: key, domainIdentifier: domain, attributeSet: a)
            })
        }
    }

    static func clear(_ who: Owner?) {
        jobs[who]?.cancel()
        last[who] = nil
        CSSearchableIndex.default().deleteSearchableItems(withDomainIdentifiers: [domain(who)], completionHandler: nil)
    }

    /// The chat a search result was tapped for (`NamedChat`).
    nonisolated static func key(_ a: NSUserActivity) -> String? {
        a.activityType == CSSearchableItemActionType ? a.userInfo?[CSSearchableItemActivityIdentifier] as? String : nil
    }
}
