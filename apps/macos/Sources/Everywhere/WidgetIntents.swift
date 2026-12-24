import AppIntents
import WidgetKit

/// One of the widgets silicons made, to pick for a place on the desktop.
struct MadeWidgetEntity: AppEntity {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Widget")
    static let defaultQuery = MadeWidgetQuery()

    /// `<handle>/<id>`.
    var id: String
    var title: String
    var note: String?

    init(_ w: SiliconWidget) { id = w.key; title = w.title; note = w.silicon.map { "From \($0.label)" } }
    init(id: String, title: String, note: String? = nil) { self.id = id; self.title = title; self.note = note }

    var displayRepresentation: DisplayRepresentation {
        if let note { return DisplayRepresentation(title: "\(title)", subtitle: "\(note)") }
        return DisplayRepresentation(title: "\(title)")
    }
}

struct MadeWidgetQuery: EntityQuery {
    static let automatic = MadeWidgetEntity(id: WidgetSpot.auto, title: "Any", note: "Your silicons choose")

    /// One its silicon took away keeps its place, so the widget can say so.
    func entities(for identifiers: [String]) async throws -> [MadeWidgetEntity] {
        let all = WidgetShelf.made().widgets
        return identifiers.map { id in id == WidgetSpot.auto ? Self.automatic : all.first { $0.key == id }.map(MadeWidgetEntity.init) ?? MadeWidgetEntity(id: id, title: "Gone") }
    }
    func suggestedEntities() async throws -> [MadeWidgetEntity] { [Self.automatic] + WidgetShelf.made().widgets.map(MadeWidgetEntity.init) }
    func defaultResult() async -> MadeWidgetEntity? { Self.automatic }
}

struct SiliconWidgetChoice: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Silicon widget"
    static let description = IntentDescription("Something one of your silicons keeps here for you.")
    @Parameter(title: "Widget") var widget: MadeWidgetEntity?
}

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
        WidgetShelf.tick(key, row, checked)
        WidgetCenter.shared.reloadAllTimelines()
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

    func perform() async throws -> some IntentResult { WidgetShelf.tap(key, button); return .result() }
}

/// A carousel moved on (or back).
struct WidgetPageIntent: AppIntent {
    static let title: LocalizedStringResource = "Turn the page"
    static let isDiscoverable = false
    @Parameter(title: "Widget") var key: String
    @Parameter(title: "Pages") var pages: String
    @Parameter(title: "By") var by: Int

    init() {}
    init(key: String, pages: String, by: Int) { self.key = key; self.pages = pages; self.by = by }

    func perform() async throws -> some IntentResult { WidgetShelf.turn(key, pages, by: by); return .result() }
}
