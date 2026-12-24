import Foundation
import SwiftUI
#if canImport(ActivityKit)
import ActivityKit
#endif

// ---------- a silicon at work, as a Live Activity ----------

#if canImport(ActivityKit)
/// A silicon on the carbon's message, followed from the lock screen and the Dynamic Island. What
/// never changes is here; what does is `ContentState`, which Beetle also pushes once the app sleeps
/// (server: `{ label, steps, done, finished, answer }`, all five always).
struct WorkingAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable, Sendable {
        /// What it is doing now: "Reading your calendar", "Writing the answer".
        var label: String
        /// Steps so far, and how many of them are done.
        var steps: Int
        var done: Int
        /// The answer came (or the work stopped).
        var finished: Bool
        /// The answer's first words, once it came.
        var answer: String

        init(label: String = "On your message", steps: Int = 0, done: Int = 0, finished: Bool = false, answer: String = "") {
            self.label = label; self.steps = steps; self.done = done; self.finished = finished; self.answer = answer
        }

        // Read loosely: a Beetle that leaves a field out (or adds one) still updates the activity.
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            label = (try? c.decode(String.self, forKey: .label)) ?? "On your message"
            steps = (try? c.decode(Int.self, forKey: .steps)) ?? 0
            done = (try? c.decode(Int.self, forKey: .done)) ?? 0
            finished = (try? c.decode(Bool.self, forKey: .finished)) ?? false
            answer = (try? c.decode(String.self, forKey: .answer)) ?? ""
        }
    }

    /// The chat (`s:<handle>`), the silicon's name, and what its creature is drawn from.
    var key: String
    var title: String
    var seed: String
    /// Its photo's address, when it has one (the app keeps the bytes where the widget can read them).
    var photo: String?
    var startedAt: Date

    var who: Who { Who(id: key, name: title, pfp: photo, kind: "silicon", seed: seed) }
}
#endif

#if !BEETLE_EXTENSION || BEETLE_WIDGETS
import AppIntents
import WidgetKit

// ---------- chats, as Siri, Spotlight and Shortcuts know them ----------

/// A chat of the carbon's: a silicon, a person or a group.
struct BeetleChatEntity: AppEntity, Sendable {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Chat")
    static let defaultQuery = BeetleChatQuery()

    var id: String
    var title: String
    var kind: String
    var seed: String?

    init(_ c: WidgetStore.Chat) { id = c.key; title = c.title; kind = c.kind; seed = c.isSilicon ? c.who.creature : nil }
    init(id: String, title: String, kind: String = "silicon", seed: String? = nil) { self.id = id; self.title = title; self.kind = kind; self.seed = seed }

    var displayRepresentation: DisplayRepresentation {
        let subtitle: LocalizedStringResource = kind == "silicon" ? "Silicon" : kind == "group" ? "Group" : "Chat"
        if let seed, let png = Creature.image(seed, side: 60, face: true, round: true).pngData() {
            return DisplayRepresentation(title: "\(title)", subtitle: subtitle, image: .init(data: png))
        }
        return DisplayRepresentation(title: "\(title)", subtitle: subtitle, image: .init(systemName: kind == "group" ? "person.3.fill" : "person.crop.circle.fill"))
    }
}

struct BeetleChatQuery: EntityStringQuery {
    private func all() async -> [WidgetStore.Chat] {
        if let c = WidgetStore.chats(), !c.items.isEmpty { return c.items }
        return await WidgetStore.freshChats(force: true)?.items ?? []
    }

    func entities(for identifiers: [String]) async throws -> [BeetleChatEntity] {
        let items = await all()
        return identifiers.compactMap { id in items.first { $0.key == id }.map(BeetleChatEntity.init) }
    }

    func entities(matching string: String) async throws -> [BeetleChatEntity] {
        let q = string.lowercased()
        return await all().filter { $0.title.lowercased().contains(q) }.map(BeetleChatEntity.init)
    }

    func suggestedEntities() async throws -> [BeetleChatEntity] { await all().map(BeetleChatEntity.init) }
}

/// A silicon the carbon can ask.
struct BeetleSiliconEntity: AppEntity, Sendable {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Silicon")
    static let defaultQuery = BeetleSiliconQuery()

    var id: String
    var title: String
    var seed: String

    init(_ c: WidgetStore.Chat) { id = c.key; title = c.title; seed = c.who.creature }

    var displayRepresentation: DisplayRepresentation {
        if let png = Creature.image(seed, side: 60, face: true, round: true).pngData() {
            return DisplayRepresentation(title: "\(title)", image: .init(data: png))
        }
        return DisplayRepresentation(title: "\(title)")
    }
}

struct BeetleSiliconQuery: EntityStringQuery {
    private func all() async -> [WidgetStore.Chat] {
        var items = WidgetStore.chats()?.items ?? []
        if items.isEmpty { items = await WidgetStore.freshChats(force: true)?.items ?? [] }
        return items.filter(\.isSilicon)
    }

    func entities(for identifiers: [String]) async throws -> [BeetleSiliconEntity] {
        let items = await all()
        return identifiers.compactMap { id in items.first { $0.key == id }.map(BeetleSiliconEntity.init) }
    }

    func entities(matching string: String) async throws -> [BeetleSiliconEntity] {
        let q = string.lowercased()
        return await all().filter { $0.title.lowercased().contains(q) }.map(BeetleSiliconEntity.init)
    }

    func suggestedEntities() async throws -> [BeetleSiliconEntity] { await all().map(BeetleSiliconEntity.init) }
}

// ---------- which of the silicons' widgets a home-screen widget shows ----------

struct MadeWidgetEntity: AppEntity, Sendable {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Widget")
    static let defaultQuery = MadeWidgetQuery()

    /// `<handle>/<id>`.
    var id: String
    var title: String
    var from: String?

    init(_ w: SiliconWidget) { id = w.key; title = w.title; from = w.silicon?.label }
    init(id: String, title: String, from: String? = nil) { self.id = id; self.title = title; self.from = from }

    var displayRepresentation: DisplayRepresentation {
        if let from { return DisplayRepresentation(title: "\(title)", subtitle: "From \(from)") }
        return DisplayRepresentation(title: "\(title)")
    }
}

struct MadeWidgetQuery: EntityQuery {
    private func all() async -> [SiliconWidget] {
        if let m = WidgetStore.made(), !m.widgets.isEmpty { return m.widgets }
        return await WidgetStore.freshMade(force: true)?.widgets ?? []
    }

    /// One its silicon took away keeps its place, so the widget can say so instead of forgetting what it showed.
    func entities(for identifiers: [String]) async throws -> [MadeWidgetEntity] {
        let all = await all()
        return identifiers.map { id in all.first { $0.key == id }.map(MadeWidgetEntity.init) ?? MadeWidgetEntity(id: id, title: "Gone") }
    }

    func suggestedEntities() async throws -> [MadeWidgetEntity] { await all().map(MadeWidgetEntity.init) }

    /// A new widget shows the only one there is without asking.
    func defaultResult() async -> MadeWidgetEntity? {
        let all = await all()
        return all.count == 1 ? MadeWidgetEntity(all[0]) : nil
    }
}

struct SiliconWidgetChoice: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Silicon widget"
    static let description = IntentDescription("Something one of your silicons keeps on your home screen.")

    @Parameter(title: "Widget")
    var widget: MadeWidgetEntity?

    init() {}
    init(widget: MadeWidgetEntity?) { self.widget = widget }
}

// ---------- taps on a silicon's widget ----------

/// A tick box ticked (or not): it shows at once, and its silicon hears of it.
struct WidgetTickIntent: AppIntent {
    static let title: LocalizedStringResource = "Tick a row"
    static let isDiscoverable = false

    @Parameter(title: "Widget") var key: String
    @Parameter(title: "Row") var row: String
    @Parameter(title: "Ticked") var checked: Bool

    init() {}
    init(key: String, row: String, checked: Bool) { self.key = key; self.row = row; self.checked = checked }

    func perform() async throws -> some IntentResult {
        WidgetStore.tick(key, row, checked)
        WidgetStore.queue(widget: key, row: row, checked: checked)
        await WidgetStore.patiently(4) { await WidgetStore.flush() }
        return .result()
    }
}

/// A button tapped: its silicon hears of it, and it says "Sent" for a moment.
struct WidgetTapIntent: AppIntent {
    static let title: LocalizedStringResource = "Tap a button"
    static let isDiscoverable = false

    @Parameter(title: "Widget") var key: String
    @Parameter(title: "Button") var button: String

    init() {}
    init(key: String, button: String) { self.key = key; self.button = button }

    func perform() async throws -> some IntentResult {
        WidgetStore.queue(widget: key, button: button)
        await WidgetStore.patiently(4) { await WidgetStore.flush() }
        WidgetStore.tap(key, button)
        return .result()
    }
}

extension WidgetStore {
    /// Waits for `work` no longer than `seconds`: a tap must not hang the widget on a slow network
    /// (what was not sent stays queued, and goes with the next look).
    static func patiently(_ seconds: Double, _ work: @escaping @Sendable () async -> Bool) async {
        await withTaskGroup(of: Void.self) { group in
            group.addTask { _ = await work() }
            group.addTask { try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000)) }
            await group.next()
            group.cancelAll()
        }
    }
}

// ---------- Ask, from Control Centre, the lock screen and the Action button ----------

/// Opens Beetle with the silicon that answers ready in a sheet. With `voice` it listens at once.
struct OpenAskIntent: AppIntent {
    static let title: LocalizedStringResource = "Ask your silicon"
    static let description = IntentDescription("Opens your silicon’s chat over whatever is on screen, ready for your question.")
    static var supportedModes: IntentModes { .foreground }

    @Parameter(title: "Listen", default: false)
    var voice: Bool

    init() {}
    init(voice: Bool) { self.voice = voice }

    @MainActor
    func perform() async throws -> some IntentResult {
        #if !BEETLE_EXTENSION
        Ask.open(voice: voice)
        #endif
        return .result()
    }
}

// ---------- "Stop", on the Live Activity ----------

#if canImport(ActivityKit)
/// Stops the silicon's work on the carbon's message, from the lock screen or the Dynamic Island.
struct StopWorkIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Stop"
    static let isDiscoverable = false

    @Parameter(title: "Chat") var key: String

    init() {}
    init(key: String) { self.key = key }

    func perform() async throws -> some IntentResult {
        if key.hasPrefix("s:") { _ = try? await Api.shared.post("\(chatPath(key))/chat/stop") }
        #if !BEETLE_EXTENSION
        await MainActor.run { Working.answered(key: key) }
        #endif
        for a in Activity<WorkingAttributes>.activities where a.attributes.key == key {
            await a.end(nil, dismissalPolicy: .immediate)
        }
        return .result()
    }
}
#endif
#endif
