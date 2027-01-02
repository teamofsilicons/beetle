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
    /// The account it was asked in, and its name where there are several. (Nil on one that began before there could be.)
    var account: String?
    var place: String?

    var owner: Owner? { account.flatMap(SessionStore.shared.named) }
    var name: String { NamedChat(key, of: owner).name }
    /// The chat a tap opens, in its account.
    var url: URL { NamedChat(key, of: owner).url }

    var who: Who { Who(id: key, name: title, pfp: photo, kind: "silicon", seed: seed) }
}

// ---------- something of a silicon's own, as a Live Activity ----------

/// What a silicon keeps on the carbon's lock screen and Dynamic Island for a while (`beetle-interface
/// phone live set`): a cab arriving, an order on its way, a countdown. Beetle starts it by push (the
/// type's name is in that push: don't rename it), or the app does while it is open; from then Beetle
/// pushes each change. Nothing here is a Date: what Beetle pushes is read as plain JSON.
struct SiliconLiveAttributes: ActivityAttributes {
    /// All of it, every time (server: these ten keys, always).
    struct ContentState: Codable, Hashable, Sendable {
        var title: String
        var note: String
        /// A Phosphor icon, by name; and one of the widgets' tones.
        var icon: String
        var tone: String
        /// The big part: words, or a moment it counts down to (`until`, Unix seconds; 0 for none).
        var value: String
        var label: String
        /// 0 to 1; below 0 for none.
        var progress: Double
        var progressLabel: String
        var until: Double
        /// Its last state: nothing ticks any more.
        var ended: Bool

        enum CodingKeys: String, CodingKey {
            case title, note, icon, tone, value, label, progress, progressLabel = "progress_label", until, ended
        }

        init(title: String = "", note: String = "", icon: String = "", tone: String = "blue", value: String = "", label: String = "",
             progress: Double = -1, progressLabel: String = "", until: Double = 0, ended: Bool = false) {
            self.title = title; self.note = note; self.icon = icon; self.tone = tone; self.value = value; self.label = label
            self.progress = progress; self.progressLabel = progressLabel; self.until = until; self.ended = ended
        }

        // Read loosely: a Beetle that leaves a field out (or adds one) still updates the activity.
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            let word = { (k: CodingKeys) in (try? c.decode(String.self, forKey: k)) ?? "" }
            title = word(.title); note = word(.note); icon = word(.icon); value = word(.value); label = word(.label)
            progressLabel = word(.progressLabel)
            tone = word(.tone).isEmpty ? "blue" : word(.tone)
            progress = (try? c.decode(Double.self, forKey: .progress)) ?? -1
            until = (try? c.decode(Double.self, forKey: .until)) ?? 0
            ended = (try? c.decode(Bool.self, forKey: .ended)) ?? false
        }

        /// The moment it counts down to, when it has one.
        var target: Date? { until > 0 ? Date(timeIntervalSince1970: until) : nil }
        /// 0 to 1, when it shows progress.
        var share: Double? { progress >= 0 ? min(1, progress) : nil }
    }

    /// `<handle>/<id>`: whose it is, and which of theirs.
    var key: String
    /// The chat a tap opens (`s:<handle>`).
    var chat: String
    /// The silicon, as Beetle's pages know it ("" where it has none): its face is drawn from these.
    var id: String
    var name: String
    var uuid: String
    var pfp: String
    var seed: String

    init(key: String, chat: String, id: String = "", name: String = "", uuid: String = "", pfp: String = "", seed: String = "") {
        self.key = key; self.chat = chat; self.id = id; self.name = name; self.uuid = uuid; self.pfp = pfp; self.seed = seed
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let word = { (k: CodingKeys) in (try? c.decode(String.self, forKey: k)) ?? "" }
        key = word(.key); chat = word(.chat); id = word(.id); name = word(.name); uuid = word(.uuid); pfp = word(.pfp); seed = word(.seed)
    }

    var who: Who {
        Who(id: id.isEmpty ? key : id, name: name, pfp: pfp.isEmpty ? nil : pfp, kind: "silicon", uuid: uuid.isEmpty ? nil : uuid, seed: seed.isEmpty ? nil : seed)
    }
    /// The chat a tap opens, even when Beetle left it out.
    var opens: String { chat.isEmpty ? "s:" + (key.split(separator: "/").first.map(String.init) ?? "") : chat }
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

    /// The account it is in, by name, where there are several.
    var place: String?

    init(_ c: WidgetStore.Chat, of who: Owner?) { id = NamedChat(c.key, of: who).name; title = c.title; kind = c.kind; seed = c.isSilicon ? c.who.creature : nil; place = AccountHere.says(who) }
    init(id: String, title: String, kind: String = "silicon", seed: String? = nil) { self.id = id; self.title = title; self.kind = kind; self.seed = seed }

    var displayRepresentation: DisplayRepresentation {
        let what = kind == "silicon" ? "Silicon" : kind == "group" ? "Group" : "Chat"
        let subtitle: LocalizedStringResource = "\(place.map { "\(what) · \($0)" } ?? what)"
        if let seed, let png = Creature.image(seed, side: 60, face: true, round: true).pngData() {
            return DisplayRepresentation(title: "\(title)", subtitle: subtitle, image: .init(data: png))
        }
        return DisplayRepresentation(title: "\(title)", subtitle: subtitle, image: .init(systemName: kind == "group" ? "person.3.fill" : "person.crop.circle.fill"))
    }
}

struct BeetleChatQuery: EntityStringQuery {
    private func all() async -> [BeetleChatEntity] { await WidgetStore.everyChat().map { BeetleChatEntity($0.chat, of: $0.who) } }

    func entities(for identifiers: [String]) async throws -> [BeetleChatEntity] {
        let items = await all()
        return identifiers.compactMap { id in items.first { $0.id == id } }
    }

    func entities(matching string: String) async throws -> [BeetleChatEntity] {
        let q = string.lowercased()
        return await all().filter { $0.title.lowercased().contains(q) }
    }

    func suggestedEntities() async throws -> [BeetleChatEntity] { await all() }
}

/// A silicon the carbon can ask.
struct BeetleSiliconEntity: AppEntity, Sendable {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Silicon")
    static let defaultQuery = BeetleSiliconQuery()

    var id: String
    var title: String
    var seed: String

    var place: String?

    init(_ c: WidgetStore.Chat, of who: Owner?) { id = NamedChat(c.key, of: who).name; title = c.title; seed = c.who.creature; place = AccountHere.says(who) }

    var displayRepresentation: DisplayRepresentation {
        let subtitle: LocalizedStringResource? = place.map { "\($0)" }
        if let png = Creature.image(seed, side: 60, face: true, round: true).pngData() {
            return DisplayRepresentation(title: "\(title)", subtitle: subtitle, image: .init(data: png))
        }
        return DisplayRepresentation(title: "\(title)", subtitle: subtitle)
    }
}

struct BeetleSiliconQuery: EntityStringQuery {
    private func all() async -> [BeetleSiliconEntity] { await WidgetStore.everyChat().filter(\.chat.isSilicon).map { BeetleSiliconEntity($0.chat, of: $0.who) } }

    func entities(for identifiers: [String]) async throws -> [BeetleSiliconEntity] {
        let items = await all()
        return identifiers.compactMap { id in items.first { $0.id == id } }
    }

    func entities(matching string: String) async throws -> [BeetleSiliconEntity] {
        let q = string.lowercased()
        return await all().filter { $0.title.lowercased().contains(q) }
    }

    func suggestedEntities() async throws -> [BeetleSiliconEntity] { await all() }
}

// ---------- which of the silicons' widgets a home-screen widget shows ----------

struct MadeWidgetEntity: AppEntity, Sendable {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Widget")
    static let defaultQuery = MadeWidgetQuery()

    /// `<handle>/<id>`.
    var id: String
    var title: String
    /// The line under it: who made it.
    var note: String?

    init(_ w: SiliconWidget, of who: Owner?) {
        id = w.key; title = w.title
        note = [w.silicon.map { "From \($0.label)" }, AccountHere.says(who)].compactMap { $0 }.joined(separator: " · ").nilIfBlank
    }
    init(id: String, title: String, note: String? = nil) { self.id = id; self.title = title; self.note = note }

    var displayRepresentation: DisplayRepresentation {
        if let note { return DisplayRepresentation(title: "\(title)", subtitle: "\(note)") }
        return DisplayRepresentation(title: "\(title)")
    }
}

struct MadeWidgetQuery: EntityQuery {
    private func all() async -> [MadeWidgetEntity] {
        var all = WidgetStore.everyMade()
        if all.allSatisfy(\.made.widgets.isEmpty) { all = await WidgetStore.freshEvery(force: true) }
        return all.flatMap { one in one.made.widgets.map { MadeWidgetEntity($0, of: one.who) } }
    }

    /// Beetle picks what it shows: a widget that shows nowhere else on this home screen yet.
    static let automatic = MadeWidgetEntity(id: WidgetSpot.auto, title: "Any", note: "Your silicons choose")

    /// One its silicon took away keeps its place, so the widget can say so instead of forgetting what it showed.
    func entities(for identifiers: [String]) async throws -> [MadeWidgetEntity] {
        let all = await all()
        return identifiers.map { id in
            id == WidgetSpot.auto ? Self.automatic : all.first { $0.id == id } ?? MadeWidgetEntity(id: id, title: "Gone")
        }
    }

    func suggestedEntities() async throws -> [MadeWidgetEntity] { [Self.automatic] + (await all()) }

    /// A new widget is on Any. (iOS keeps what this answers with the widget, and two widgets
    /// alike are one to it: a widget cannot be told apart from another of its size this way.)
    func defaultResult() async -> MadeWidgetEntity? { Self.automatic }
}

struct SiliconWidgetChoice: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Silicon widget"
    static let description = IntentDescription("Something one of your silicons keeps on your home screen.")

    @Parameter(title: "Widget")
    var widget: MadeWidgetEntity?

    init() {}
    init(widget: MadeWidgetEntity?) { self.widget = widget }
}

extension WidgetSpot {
    /// The Beetle widgets for silicons' own on this phone's home and lock screens now, as Beetle hears
    /// of them: one spot for each size left on Any, one for each size and widget its carbon
    /// picked. nil when iOS would not say.
    static func placed() async -> [WidgetSpot]? {
        let infos: [WidgetInfo]? = await answered(within: 5) { got in WidgetCenter.shared.getCurrentConfigurations { got(try? $0.get()) } }
        guard let infos else { return nil }
        var seen = Set<String>()
        var out: [WidgetSpot] = []
        for info in infos {
            guard let slot = BeetleWidgetKind.slot(of: info.kind) else { continue }
            let spot = WidgetSpot(size: SiliconWidgetView.size(info.family), pin: info.widgetConfigurationIntent(of: SiliconWidgetChoice.self)?.widget?.id, slot: slot)
            if seen.insert(spot.id).inserted { out.append(spot) }
        }
        return out.sorted { $0.id < $1.id }
    }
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
        await WidgetStore.asOwner(of: key) {
            WidgetStore.tick(key, row, checked)
            WidgetStore.queue(widget: key, row: row, checked: checked)
            await WidgetStore.patiently(4) { await WidgetStore.flush() }
        }
        // The same widget may be on the home screen twice: iOS only draws the one that was tapped again.
        WidgetStore.reload(BeetleWidgetKind.silicons)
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
        await WidgetStore.asOwner(of: key) {
            WidgetStore.tap(key, button)
            WidgetStore.queue(widget: key, button: button)
            await WidgetStore.patiently(4) { await WidgetStore.flush() }
        }
        return .result()
    }
}

/// A carousel moved on (or back) with a tap: the widget shows its next page, without opening Beetle.
struct WidgetPageIntent: AppIntent {
    static let title: LocalizedStringResource = "Turn the page"
    static let isDiscoverable = false

    @Parameter(title: "Widget") var key: String
    @Parameter(title: "Pages") var pages: String
    @Parameter(title: "By") var by: Int

    init() {}
    init(key: String, pages: String, by: Int) { self.key = key; self.pages = pages; self.by = by }

    func perform() async throws -> some IntentResult {
        WidgetStore.turn(key, pages, by: by)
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
    static let openAppWhenRun = true          // before iOS 26; from 26 on, supportedModes says the same
    @available(iOS 26.0, *)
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

    /// The chat, with its account (`NamedChat`).
    @Parameter(title: "Chat") var key: String

    init() {}
    init(key: String) { self.key = key }

    func perform() async throws -> some IntentResult {
        SessionStore.shared.reload()
        let chat = NamedChat(key), who = chat.owner ?? SessionStore.shared.owner
        if chat.key.hasPrefix("s:") { _ = try? await Api.of(who).post("\(chatPath(chat.key))/chat/stop") }
        #if !BEETLE_EXTENSION
        await MainActor.run { Working.answered(key: chat.key, of: who) }
        #endif
        for a in Activity<WorkingAttributes>.activities where a.attributes.name == key {
            await a.end(nil, dismissalPolicy: .immediate)
        }
        return .result()
    }
}
#endif
#endif
