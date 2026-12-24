import WidgetKit
import SwiftUI
import AppIntents
import ActivityKit

/// Beetle on the home screen, the lock screen, the Dynamic Island and in Control Centre: the chats
/// (with "Ask" a silicon), how much of each AI account is left, the widgets silicons make, a silicon
/// at work, and the Ask controls. The views are in Shared/Everywhere/WidgetViews.swift (the app
/// shows the same ones in Settings); what they draw from is WidgetStore.
@main
struct BeetleWidgets: WidgetBundle {
    init() { Fonts.register() }

    var body: some Widget {
        ChatsWidget()
        UsageWidget()
        SiliconHomeWidget()
        WorkingLiveActivity()
        AskControl()
        AskVoiceControl()
    }
}

/// How long until WidgetKit is asked to look again by itself. The app (and a push) redraws sooner.
private let look: TimeInterval = 20 * 60

/// APNs' token for Beetle's widgets: Beetle pushes to it when what a widget shows changes, and
/// WidgetKit then asks for the timelines again. The app sends it with the phone's registration.
struct BeetleWidgetPush: WidgetPushHandler {
    func pushTokenDidChange(_ pushInfo: WidgetPushInfo, widgets: [WidgetInfo]) {
        Prefs.shared.set(pushInfo.token.map { String(format: "%02x", $0) }.joined(), "widget_push_token")
    }
}

// ---------- chats ----------

struct ChatsEntry: TimelineEntry {
    let date: Date
    var chats: WidgetStore.Chats?
    var signedIn = true
    var faces: [String: UIImage] = [:]
}

struct ChatsProvider: TimelineProvider {
    func placeholder(in context: Context) -> ChatsEntry { ChatsEntry(date: .now, chats: ChatsWidgetView.sample) }

    func getSnapshot(in context: Context, completion: @escaping @Sendable (ChatsEntry) -> Void) {
        if context.isPreview { completion(placeholder(in: context)); return }
        Task { completion(await entry(fresh: false)) }
    }

    func getTimeline(in context: Context, completion: @escaping @Sendable (Timeline<ChatsEntry>) -> Void) {
        Task { completion(Timeline(entries: [await entry(fresh: true)], policy: .after(Date().addingTimeInterval(look)))) }
    }

    private func entry(fresh: Bool) async -> ChatsEntry {
        guard WidgetStore.signedIn else { return ChatsEntry(date: .now, chats: nil, signedIn: false) }
        let chats = fresh ? await WidgetStore.freshChats() : WidgetStore.chats()
        let faces = await WidgetFaces.of((chats?.items ?? []).prefix(12).map { ($0.key, $0.who) })
        return ChatsEntry(date: .now, chats: chats, faces: faces)
    }
}

struct ChatsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: BeetleWidgetKind.chats, provider: ChatsProvider()) { e in
            ChatsFamily(entry: e).beetleWidgetCard()
        }
        .configurationDisplayName("Chats")
        .description("Ask a silicon, and see who wrote.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .systemExtraLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline])
        .contentMarginsDisabled()
        .pushHandler(BeetleWidgetPush.self)
    }
}

private struct ChatsFamily: View {
    var entry: ChatsEntry
    @Environment(\.widgetFamily) private var family
    var body: some View { ChatsWidgetView(chats: entry.chats, signedIn: entry.signedIn, faces: entry.faces, family: family) }
}

// ---------- limits ----------

struct UsageEntry: TimelineEntry {
    let date: Date
    var usage: WidgetStore.Usage?
    var signedIn = true
}

struct UsageProvider: TimelineProvider {
    func placeholder(in context: Context) -> UsageEntry { UsageEntry(date: .now, usage: UsageWidgetView.sample) }

    func getSnapshot(in context: Context, completion: @escaping @Sendable (UsageEntry) -> Void) {
        if context.isPreview { completion(placeholder(in: context)); return }
        completion(WidgetStore.signedIn ? UsageEntry(date: .now, usage: WidgetStore.usage()) : UsageEntry(date: .now, usage: nil, signedIn: false))
    }

    func getTimeline(in context: Context, completion: @escaping @Sendable (Timeline<UsageEntry>) -> Void) {
        Task {
            let entry = WidgetStore.signedIn ? UsageEntry(date: .now, usage: await WidgetStore.freshUsage()) : UsageEntry(date: .now, usage: nil, signedIn: false)
            completion(Timeline(entries: [entry], policy: .after(Date().addingTimeInterval(look))))
        }
    }
}

struct UsageWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: BeetleWidgetKind.usage, provider: UsageProvider()) { e in
            UsageFamily(entry: e).beetleWidgetCard()
        }
        .configurationDisplayName("Limits")
        .description("What’s left of each AI account.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline])
        .contentMarginsDisabled()
        .pushHandler(BeetleWidgetPush.self)
    }
}

private struct UsageFamily: View {
    var entry: UsageEntry
    @Environment(\.widgetFamily) private var family
    var body: some View { UsageWidgetView(usage: entry.usage, signedIn: entry.signedIn, family: family) }
}

// ---------- the silicons' own ----------

struct SiliconEntry: TimelineEntry {
    let date: Date
    var kind: MadeKind
    var widget: SiliconWidget?
    var face: UIImage?
    var tapped: Set<String> = []
}

struct SiliconProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> SiliconEntry { SiliconEntry(date: .now, kind: .made, widget: SiliconWidgetView.sample) }

    func snapshot(for configuration: SiliconWidgetChoice, in context: Context) async -> SiliconEntry {
        if context.isPreview { return placeholder(in: context) }
        return await entries(configuration, fresh: false).first ?? placeholder(in: context)
    }

    func timeline(for configuration: SiliconWidgetChoice, in context: Context) async -> Timeline<SiliconEntry> {
        Timeline(entries: await entries(configuration, fresh: true), policy: .after(Date().addingTimeInterval(look)))
    }

    /// What this home-screen widget shows now, and again at each moment it changes by itself: a
    /// tapped button going back from "Sent", a countdown's words moving on or reaching "Now".
    private func entries(_ configuration: SiliconWidgetChoice, fresh: Bool) async -> [SiliconEntry] {
        let now = Date()
        guard WidgetStore.signedIn else { return [SiliconEntry(date: now, kind: .signedOut)] }
        let all = (fresh ? await WidgetStore.freshMade() : WidgetStore.made())?.widgets ?? []
        // The one picked for it; else the only one there is.
        let key = configuration.widget?.id ?? (all.count == 1 ? all[0].key : nil)
        guard let w = all.first(where: { $0.key == key }) else {
            return [SiliconEntry(date: now, kind: key != nil ? .gone : all.isEmpty ? .none : .pick)]
        }
        let face = await WidgetFaces.of(w.silicon.map { [("face", $0)] } ?? [], pixels: 72)["face"]
        var dates = [now]
        if let until = WidgetStore.tappedUntil(now) { dates.append(until) }
        dates += WidgetCountdown.changes([w], now: now, limit: 12)
        return Array(Set(dates)).sorted().map { SiliconEntry(date: $0, kind: .made, widget: w, face: face, tapped: WidgetStore.tapped(at: $0)) }
    }
}

struct SiliconHomeWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: BeetleWidgetKind.silicon, intent: SiliconWidgetChoice.self, provider: SiliconProvider()) { e in
            SiliconFamily(entry: e).beetleWidgetCard()
        }
        .configurationDisplayName("Silicon widget")
        .description("Something one of your silicons keeps here for you. Ask one to make it.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .systemExtraLarge, .accessoryRectangular])
        .contentMarginsDisabled()
        .pushHandler(BeetleWidgetPush.self)
    }
}

private struct SiliconFamily: View {
    var entry: SiliconEntry
    @Environment(\.widgetFamily) private var family
    var body: some View {
        SiliconWidgetView(kind: entry.kind, widget: entry.widget, face: entry.face, tapped: entry.tapped, now: entry.date, family: family)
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

// ---------- Ask, in Control Centre, on the lock screen, on the Action button ----------

private var askTitle: String { Prefs.shared.askName.map { "Ask \($0)" } ?? "Ask Beetle" }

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
