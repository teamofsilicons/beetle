import WidgetKit
import SwiftUI
import AppIntents
import ActivityKit

/// Beetle on the home screen, the lock screen, the Dynamic Island and in Control Centre: the
/// widgets silicons make (Silicon Widget #1, #2 and #3), a silicon at work, and the Ask controls. The views are in Shared/Everywhere/WidgetViews.swift (the app
/// shows the same ones in Settings); what they draw from is WidgetStore.
@main
struct BeetleWidgets: WidgetBundle {
    init() { Fonts.register() }

    var body: some Widget {
        SiliconWidget1()
        SiliconWidget2()
        SiliconWidget3()
        WorkingLiveActivity()
        SiliconLiveActivity()
        // Control Centre takes an app's own controls from iOS 18.
        if #available(iOS 18.0, *) {
            AskControl()
            AskVoiceControl()
        }
    }
}

/// How long until WidgetKit is asked to look again by itself. The app (and a push) redraws sooner.
private let look: TimeInterval = 20 * 60

/// APNs' token for Beetle's widgets: Beetle pushes to it when what a widget shows changes, and
/// WidgetKit then asks for the timelines again. The app sends it with the phone's registration.
/// Widgets take pushes from iOS 26. Before it they are redrawn by the app, and by themselves every 20 minutes.
@available(iOS 26.0, *)
struct BeetleWidgetPush: WidgetPushHandler {
    func pushTokenDidChange(_ pushInfo: WidgetPushInfo, widgets: [WidgetInfo]) {
        Prefs.shared.set(pushInfo.token.map { String(format: "%02x", $0) }.joined(), "widget_push_token")
    }
}

extension WidgetConfiguration {
    /// Redrawn by a push from Beetle, where the system has that.
    func beetlePushed() -> some WidgetConfiguration {
        if #available(iOS 26.0, *) {
            return pushHandler(BeetleWidgetPush.self)
        } else {
            return self
        }
    }
}

// ---------- the silicons' own ----------

struct SiliconEntry: TimelineEntry {
    let date: Date
    var kind: MadeKind
    var widget: SiliconWidget?
    var face: UIImage?
    var tapped: Set<String> = []
    /// Its own design for this size, when it has one, with the pictures it shows and its carousels' pages.
    var design: DesignPart?
    var pictures: [String: UIImage] = [:]
    var turned: [String: Int] = [:]
}

struct SiliconProvider: AppIntentTimelineProvider {
    /// Which Silicon Widget this draws: 1, 2 or 3.
    let slot: Int

    func placeholder(in context: Context) -> SiliconEntry { SiliconEntry(date: .now, kind: .made, widget: SiliconWidgetView.sample) }

    func snapshot(for configuration: SiliconWidgetChoice, in context: Context) async -> SiliconEntry {
        if context.isPreview { return placeholder(in: context) }
        return await entries(configuration, context.family, fresh: false, placed: nil).first ?? placeholder(in: context)
    }

    func timeline(for configuration: SiliconWidgetChoice, in context: Context) async -> Timeline<SiliconEntry> {
        let entries = await entries(configuration, context.family, fresh: true, placed: await WidgetSpot.placed())
        return Timeline(entries: entries, policy: .after(Date().addingTimeInterval(look)))
    }

    /// What this home-screen widget shows now, and again at each moment it changes by itself: a
    /// tapped button going back from "Sent", a countdown's words moving on or reaching "Now", a
    /// carousel moving on.
    private func entries(_ configuration: SiliconWidgetChoice, _ family: WidgetFamily, fresh: Bool, placed: [WidgetSpot]?) async -> [SiliconEntry] {
        guard WidgetStore.signedIn else { return [SiliconEntry(date: Date(), kind: .signedOut)] }
        // Its spot: the one its carbon set it to, else whatever Beetle says widgets of its size show.
        let spot = WidgetSpot(size: SiliconWidgetView.size(family), pin: configuration.widget?.id, slot: slot)
        var made = fresh ? await WidgetStore.freshMade() : WidgetStore.made()
        if fresh, let told = await WidgetStore.tell(spot, placed: placed) { made = told }
        let all = made?.widgets ?? []
        // A spot Beetle gave nothing (every widget is shown in another, or iOS still counts this
        // widget as it was before it was resized, and that holds on to what it showed) is not left
        // empty: it shows a widget no spot was set to, else the first.
        let set = Set(WidgetStore.spots().compactMap(\.pin))
        let key = spot.pin ?? made?.spots?[spot.id] ?? (all.first { !set.contains($0.key) } ?? all.first)?.key
        guard let w = all.first(where: { $0.key == key }) else {
            return [SiliconEntry(date: Date(), kind: spot.pin != nil ? .gone : .none)]
        }
        let design = family == .accessoryRectangular ? nil : WidgetDesign.pick(w, size: spot.size)
        let face = design == nil ? await WidgetFaces.of(w.silicon.map { [("face", $0)] } ?? [], pixels: 72)["face"] : nil
        let pictures = await WidgetFaces.pictures(WidgetDesign.pictures(design), pixels: family == .systemSmall ? 400 : 800)
        // Read only now: what is above may take seconds, and a "Sent" that began before it would be over
        // by the time the home screen has this.
        let now = Date()
        var dates = [now]
        WidgetStore.showTaps(now)
        if let until = WidgetStore.tappedUntil(now) { dates.append(until) }
        dates += design == nil ? WidgetCountdown.changes([w], now: now, limit: 12) : WidgetDesign.countdowns(design, now: now) + WidgetDesign.turns(design, now: now)
        let turned = WidgetStore.turned()
        return Array(Set(dates)).sorted().prefix(30).map {
            SiliconEntry(date: $0, kind: .made, widget: w, face: face, tapped: WidgetStore.tapped(at: $0), design: design, pictures: pictures, turned: turned)
        }
    }
}

/// iOS tells two widgets of one kind and size apart by nothing, so each number is a kind of its own:
/// a silicon can fill #1, #2 and #3 of every size, and a carbon can have three of a size that differ.
private func siliconWidget(_ slot: Int) -> some WidgetConfiguration {
    AppIntentConfiguration(kind: BeetleWidgetKind.silicon(slot), intent: SiliconWidgetChoice.self, provider: SiliconProvider(slot: slot)) { e in
        SiliconFamily(entry: e).containerBackground(for: .widget) { (e.kind == .made && e.design != nil ? WidgetDesignView.ground(e.widget) : nil) ?? Ui.background }
    }
    // A name built from parts crashes the gallery ("Formatted text … is not supported"): each is whole.
    .configurationDisplayName(slot == 1 ? "Silicon Widget #1" : slot == 2 ? "Silicon Widget #2" : "Silicon Widget #3")
    .description("Something one of your silicons keeps here for you. Ask one to make it.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .systemExtraLarge, .accessoryRectangular])
    .contentMarginsDisabled()
    .beetlePushed()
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

// ---------- a silicon at work ----------

struct WorkingLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: WorkingAttributes.self) { context in
            WorkingLockView(attributes: context.attributes, state: context.state)
                .activityBackgroundTint(Ui.background)
                .activitySystemActionForegroundColor(Ui.ink)
                .widgetURL(ChatsWidgetView.chatURL(context.attributes.key))
        } dynamicIsland: { context in
            let a = context.attributes
            let s = context.state
            let color = WorkingLook.color(a, onDark: true)
            let photo = WidgetFaces.cached(a.who)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    WidgetFace(who: a.who, photo: photo, size: 44).padding(.leading, 4).padding(.top, 2)
                }
                DynamicIslandExpandedRegion(.center) {
                    VStack(alignment: .leading, spacing: 0) {
                        widgetText(a.title, 16, 650, .white).lineLimit(1)
                        widgetText(s.finished ? "Answered" : (s.steps > 0 ? WorkingLook.steps(s) : "Working"), 12.5, 450, .white.opacity(0.6))
                            .contentTransition(.numericText()).lineLimit(1)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Group {
                        if s.finished {
                            Text(verbatim: Ph.checkCircle).font(Font(Fonts.phosphor(26))).foregroundColor(color)
                        } else {
                            WorkingClock(since: a.startedAt, size: 17, color: color, width: 62)
                        }
                    }
                    .padding(.trailing, 4).padding(.top, 8)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    WorkingIslandBottom(attributes: a, state: s)
                }
            } compactLeading: {
                WidgetFace(who: a.who, photo: photo, size: 23)
            } compactTrailing: {
                if s.finished {
                    Text(verbatim: Ph.check).font(Font(Fonts.phosphor(15))).foregroundColor(color)
                } else {
                    WorkingClock(since: a.startedAt, size: 13.5, color: color, width: 40)
                }
            } minimal: {
                WidgetFace(who: a.who, photo: photo, size: 22)
            }
            .keylineTint(color)
            .widgetURL(ChatsWidgetView.chatURL(a.key))
        }
    }
}

// ---------- something of a silicon's own ----------

struct SiliconLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: SiliconLiveAttributes.self) { context in
            SiliconLiveLockView(attributes: context.attributes, state: context.state)
                .activityBackgroundTint(Ui.background)
                .activitySystemActionForegroundColor(Ui.ink)
                .widgetURL(ChatsWidgetView.chatURL(context.attributes.opens))
        } dynamicIsland: { context in
            let a = context.attributes
            let s = context.state
            let color = SiliconLiveLook.color(s, onDark: true)
            let sub = SiliconLiveLook.sub(s)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    SiliconLiveTile(attributes: a, state: s, size: 44, onDark: true).padding(.leading, 4).padding(.top, 2)
                }
                DynamicIslandExpandedRegion(.center) {
                    VStack(alignment: .leading, spacing: 0) {
                        widgetText(s.title.isBlank ? a.who.label : s.title, 16, 650, .white).lineLimit(1)
                        if !sub.isBlank { widgetText(sub, 12.5, 450, .white.opacity(0.6)).lineLimit(1) }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Group {
                        if SiliconLiveLook.big(s) {
                            SiliconLiveValue(state: s, size: 20, color: s.ended ? .white : color).contentTransition(.numericText())
                        } else if s.ended {
                            Text(verbatim: Ph.checkCircle).font(Font(Fonts.phosphor(26))).foregroundColor(color)
                        }
                    }
                    .padding(.trailing, 4).padding(.top, 8)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    SiliconLiveIslandBottom(attributes: a, state: s)
                }
            } compactLeading: {
                SiliconLiveTile(attributes: a, state: s, size: 23, onDark: true, plain: true)
            } compactTrailing: {
                SiliconLiveCompact(attributes: a, state: s)
            } minimal: {
                SiliconLiveTile(attributes: a, state: s, size: 22, onDark: true, plain: true)
            }
            .keylineTint(color)
            .widgetURL(ChatsWidgetView.chatURL(a.opens))
        }
    }
}

// ---------- Ask, in Control Centre, on the lock screen, on the Action button ----------

private var askTitle: String { Prefs.shared.askName.map { "Ask \($0)" } ?? "Ask Beetle" }

@available(iOS 18.0, *)
struct AskControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: BeetleWidgetKind.ask) {
            ControlWidgetButton(action: OpenAskIntent(voice: false)) {
                Label(askTitle, systemImage: "ladybug.fill")
            }
        }
        .displayName("Ask")
        .description("Your silicon’s chat, over whatever is on screen.")
    }
}

@available(iOS 18.0, *)
struct AskVoiceControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: BeetleWidgetKind.askVoice) {
            ControlWidgetButton(action: OpenAskIntent(voice: true)) {
                Label("\(askTitle) by voice", systemImage: "mic.fill")
            }
        }
        .displayName("Ask by voice")
        .description("Say it, and your silicon answers.")
    }
}
