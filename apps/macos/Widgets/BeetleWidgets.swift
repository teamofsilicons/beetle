import SwiftUI
import WidgetKit
import AppIntents

/// The widgets silicons make, on the desktop and in Notification Center: Silicon Widget #1, #2 and #3,
/// as on the iPhone. The app keeps what they draw (Sources/Everywhere/WidgetShelf.swift).
@main
struct BeetleWidgets: WidgetBundle {
    init() { Fonts.register() }
    var body: some Widget { SiliconWidget1(); SiliconWidget2(); SiliconWidget3() }
}

struct SiliconEntry: TimelineEntry {
    let date: Date
    var kind: MadeKind
    var widget: SiliconWidget?
    var face: NSImage?
    var tapped: Set<String> = []
    var design: DesignPart?
    var pictures: [String: NSImage] = [:]
    var turned: [String: Int] = [:]
}

struct SiliconProvider: AppIntentTimelineProvider {
    let slot: Int

    func placeholder(in context: Context) -> SiliconEntry { SiliconEntry(date: .now, kind: .made, widget: SiliconWidgetView.sample) }
    func snapshot(for c: SiliconWidgetChoice, in context: Context) async -> SiliconEntry {
        context.isPreview ? placeholder(in: context) : entries(c, context.family).first ?? placeholder(in: context)
    }
    func timeline(for c: SiliconWidgetChoice, in context: Context) async -> Timeline<SiliconEntry> {
        Timeline(entries: entries(c, context.family), policy: .after(Date().addingTimeInterval(20 * 60)))
    }

    /// What it shows now, and again at each moment it changes by itself: a tapped button going back
    /// from "Sent", a countdown's words, a carousel moving on.
    private func entries(_ c: SiliconWidgetChoice, _ family: WidgetFamily) -> [SiliconEntry] {
        let made = WidgetShelf.made(), now = Date()
        guard made.signedIn else { return [SiliconEntry(date: now, kind: .signedOut)] }
        let spot = WidgetSpot(size: SiliconWidgetView.size(family), pin: c.widget?.id, slot: slot)
        let key = spot.pin ?? made.spots[spot.id] ?? made.widgets.first?.key
        guard let w = made.widgets.first(where: { $0.key == key }) else { return [SiliconEntry(date: now, kind: spot.pin != nil ? .gone : .none)] }
        let design = WidgetDesign.pick(w, size: spot.size)
        let face = design == nil ? w.silicon?.photo.flatMap { WidgetShelf.pictures([$0], pixels: 72)[$0] } : nil
        let pictures = WidgetShelf.pictures(WidgetDesign.pictures(design), pixels: family == .systemSmall ? 400 : 800)
        var dates = [now]
        if let until = WidgetShelf.tappedUntil() { dates.append(until) }
        dates += design == nil ? WidgetCountdown.changes([w], now: now, limit: 12) : WidgetDesign.countdowns(design, now: now) + WidgetDesign.turns(design, now: now)
        let turned = WidgetShelf.turned()
        return Array(Set(dates)).sorted().prefix(30).map {
            SiliconEntry(date: $0, kind: .made, widget: w, face: face, tapped: WidgetShelf.tapped(at: $0), design: design, pictures: pictures, turned: turned)
        }
    }
}

private func siliconWidget(_ slot: Int) -> some WidgetConfiguration {
    AppIntentConfiguration(kind: WidgetShelf.kinds[slot - 1], intent: SiliconWidgetChoice.self, provider: SiliconProvider(slot: slot)) { e in
        SiliconFamily(entry: e).containerBackground(for: .widget) { (e.kind == .made && e.design != nil ? WidgetDesignView.ground(e.widget) : nil) ?? Ui.background }
    }
    // A name built from parts is refused by the gallery: each is whole.
    .configurationDisplayName(slot == 1 ? "Silicon Widget #1" : slot == 2 ? "Silicon Widget #2" : "Silicon Widget #3")
    .description("Something one of your silicons keeps here for you. Ask one to make it.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .systemExtraLarge])
    .contentMarginsDisabled()
}

struct SiliconWidget1: Widget { var body: some WidgetConfiguration { siliconWidget(1) } }
struct SiliconWidget2: Widget { var body: some WidgetConfiguration { siliconWidget(2) } }
struct SiliconWidget3: Widget { var body: some WidgetConfiguration { siliconWidget(3) } }

private struct SiliconFamily: View {
    var entry: SiliconEntry
    @Environment(\.widgetFamily) private var family
    var body: some View {
        SiliconWidgetView(kind: entry.kind, widget: entry.widget, face: entry.face, tapped: entry.tapped, now: entry.date, family: family,
                          design: entry.design, pictures: entry.pictures, turned: entry.turned)
    }
}
