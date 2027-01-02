import CryptoKit
import Foundation
#if os(iOS)
import UIKit
#endif

/// A message that was found on this device.
struct Hit: Sendable {
    var id: ArchiveID
    var at: Date?
    /// Higher is better. Above 1 it has the very words in it, below it only means much the same.
    var score: Double
    /// Where in its text the words are (`ArchiveChange.text`).
    var places: [Range<String.Index>]
}

/// Finding messages on this device, by their words and by what they mean. It keeps an index of its own in `folder`,
/// made from the archive in the background, and never holds up what is on screen.
final class LocalSearch: Sendable {
    /// How alike two meanings have to be, at least (1: the same). It belongs to the model (`Meaning`): of 40 questions, 36 had
    /// their answer above this one, and words that mean nothing found about one message each.
    static let floor: Float = 0.3

    let folder: URL
    private let archive: Archive
    private let ready = SearchReady()
    private let reader: SearchReader
    private let index: SearchIndex
    private let mine: @Sendable () -> Bool
    private let floor: Float
    private let pokes: AsyncStream<Void>.Continuation
    private let work: Task<Void, Never>

    /// `mine`: whether the archive is still the one of whom this is for. `rests`: not now, something else matters more.
    init(_ archive: Archive, _ embedder: Embedder?, folder: URL, floor: Float = LocalSearch.floor, mine: @escaping @Sendable () -> Bool = { true }, rests: @escaping @Sendable () -> Bool = { false }) {
        self.archive = archive; self.folder = folder; self.floor = floor; self.mine = mine
        ready.embedder = embedder
        let reader = SearchReader(folder)
        let index = SearchIndex(archive, folder, ready, reader, mine: mine)
        self.reader = reader; self.index = index
        let (calls, poke) = AsyncStream.makeStream(of: Void.self, bufferingPolicy: .bufferingNewest(1))
        pokes = poke
        work = Task.detached(priority: .utility) {
            // Listens before it looks, so nothing falls in between.
            let news = archive.news()
            let heard = Task { for await _ in news { poke.yield() } }
            defer { heard.cancel() }
            poke.yield()
            for await _ in calls { await Self.go(index, rests, poke) }
        }
    }

    deinit { work.cancel(); pokes.finish() }

    private static func go(_ index: SearchIndex, _ rests: @Sendable () -> Bool, _ poke: AsyncStream<Void>.Continuation) async {
        while !Task.isCancelled {
            while rests(), !Task.isCancelled { try? await Task.sleep(for: .seconds(4)) }
            let from = ContinuousClock.now
            var step = await index.follow()
            if step == .done { step = await index.number() }
            switch step {
            case .done: return
            // Half of the time at most.
            case .more: try? await Task.sleep(for: min(.seconds(2), ContinuousClock.now - from))
            case .trouble: Task { try? await Task.sleep(for: .seconds(30)); poke.yield() }; return
            }
        }
    }

    /// The embedder came, or is another one now. Until its numbers are made, words are searched as before.
    func use(_ embedder: Embedder?) async {
        ready.embedder = embedder
        await index.changedEmbedder()
        pokes.yield()
    }

    /// How many messages can be found in every way there is now, and of how many.
    func progress() async -> (done: Int, of: Int) { await index.progress() }

    // ---------- finding ----------

    /// The best first. `from` and `to` are in it themselves. Given up at once when its task is cancelled.
    func find(_ words: String, chat: String? = nil, from: Date? = nil, to: Date? = nil, limit: Int = 100) async -> [Hit] {
        guard mine(), limit > 0, let times = SearchTimes.range(from, to) else { return [] }
        let place = if let chat { await reader.chat(chat) } else { Int32?.none }
        if chat != nil, place == nil { return [] }
        async let alike = meant(words, place, times, limit)
        let said = await reader.words(words, chat: place, times, limit: limit)
        let near = await alike
        if Task.isCancelled { return [] }
        // Those with the very words, newest first; after them those that mean much the same, nearest first.
        var scores: [Int64: Double] = [:]
        for (i, id) in said.enumerated() { scores[id] = 1 + 1 / Double(60 + i) }
        for (i, id) in near.enumerated() where scores[id] == nil { scores[id] = 1 / Double(60 + i) }
        let best = scores.sorted { $0.value != $1.value ? $0.value > $1.value : $0.key > $1.key }.prefix(limit)
        let have = await reader.messages(best.map(\.key))
        if Task.isCancelled || !mine() { return [] }
        return best.compactMap { id, score in
            have[id].map { Hit(id: $0.who, at: SearchTimes.date(id), score: score, places: score > 1 ? SearchWords.places(words, in: $0.said) : []) }
        }
    }

    private func meant(_ words: String, _ chat: Int32?, _ times: ClosedRange<Int64>, _ limit: Int) async -> [Int64] {
        let slots = ready.slots
        guard let e = ready.embedder, slots.maker == SearchIndex.maker(e), !slots.scales.isEmpty, words.count > 2 || SearchWords.means(words),
              let q = try? await e.query(words), !Task.isCancelled else { return [] }
        return slots.nearest(q, chat: chat, times, floor: floor, limit: limit).map(\.id)
    }

    /// The messages themselves, for a list.
    func messages(_ hits: [Hit]) async -> [(hit: Hit, entry: Entry)] {
        let have = await archive.messages(hits.map(\.id))
        guard mine() else { return [] }
        return hits.compactMap { h in have[h.id].map { (h, $0) } }
    }

    // ---------- what it takes up ----------

    func size() async -> Int64 {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.totalFileAllocatedSizeKey])) ?? []
        return files.reduce(0) { $0 + Int64((try? $1.resourceValues(forKeys: [.totalFileAllocatedSizeKey]).totalFileAllocatedSize) ?? 0) }
    }

    /// Empties it. It is made again at once, in the background.
    func clear() async { await index.clear(); pokes.yield() }

    /// Looks again whether there is anything to do: its account is in use once more.
    func wake() { pokes.yield() }

    /// Signed out: it stops and its folder goes.
    func remove() async { work.cancel(); pokes.finish(); await index.remove() }
}

// ---------- one for each account signed in ----------

extension LocalSearch {
    private final class Place: @unchecked Sendable {
        let lock = NSLock()
        var searches: [Owner: LocalSearch] = [:], owner: Owner?, archive: Archive?, embedder: Embedder?
        var front = true, turn: Task<Void, Never>?
    }
    private static let place = Place()
    private static let root = Config.own.appendingPathComponent("Search", isDirectory: true)

    /// Of the account in use. nil while nobody is signed in, or nothing is kept here.
    static var here: LocalSearch? { SessionStore.shared.owner.flatMap { who in place.lock.withLock { place.searches[who] } } }

    /// Once, as the app starts. From then on it goes by who is signed in.
    @MainActor static func start(_ archive: Archive, _ embedder: Embedder? = nil) {
        place.lock.withLock { place.archive = archive; place.embedder = embedder }
        let told = NotificationCenter.default
        #if os(iOS)
        place.lock.withLock { place.front = UIApplication.shared.applicationState != .background }
        told.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: nil) { _ in place.lock.withLock { place.front = false } }
        told.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: nil) { _ in place.lock.withLock { place.front = true } }
        #endif
        told.addObserver(forName: SessionStore.changed, object: nil, queue: nil) { _ in look() }
        look()
        StorageParts.add(StoragePart(id: "search", name: "Search", note: "Finds messages on this \(Device.noun). Cleared, it is made again.", size: { await here?.size() ?? 0 }, clear: { await here?.clear() }))
    }

    /// The embedder for whoever is signed in now and later.
    static func use(_ embedder: Embedder?) async {
        let now = place.lock.withLock { place.embedder = embedder; return Array(place.searches.values) }
        for s in now { await s.use(embedder) }
    }

    /// Only the account in use has its index kept up. One that signed out has its folder taken away: one after the other, so it
    /// is gone before the next one's is made, which may be the same.
    private static func look() {
        let all = SessionStore.shared.signIns, owner = all.inUse
        place.lock.withLock {
            if let owner { place.searches[owner]?.wake() }
            let gone = place.searches.keys.filter { all.of($0) == nil }
            guard owner != place.owner || !gone.isEmpty else { return }
            let old = gone.compactMap { place.searches.removeValue(forKey: $0) }, before = place.turn
            place.owner = owner
            place.turn = Task.detached(priority: .utility) {
                await before?.value
                for s in old { await s.remove() }
                guard let owner else { return }
                // What a sign-out that was cut short left behind.
                let kept = Set(SessionStore.shared.all.map { name($0.owner) })
                for f in (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? [] where !kept.contains(f.lastPathComponent) { try? FileManager.default.removeItem(at: f) }
                place.lock.withLock {
                    guard place.searches[owner] == nil, SessionStore.shared.has(owner), let archive = place.archive else { return }
                    place.searches[owner] = LocalSearch(archive, place.embedder, folder: root.appendingPathComponent(name(owner), isDirectory: true), mine: { SessionStore.shared.signIns.inUse == owner }, rests: { resting() })
                }
            }
        }
    }

    private static func name(_ o: Owner) -> String { SHA256.hash(data: Data((o.base + "|" + o.accountId).utf8)).map { String(format: "%02x", $0) }.joined() }

    /// Hot, short of power, or (on a phone) not in front.
    private static func resting() -> Bool {
        let p = ProcessInfo.processInfo
        return p.isLowPowerModeEnabled || p.thermalState == .serious || p.thermalState == .critical || !place.lock.withLock { place.front }
    }
}
