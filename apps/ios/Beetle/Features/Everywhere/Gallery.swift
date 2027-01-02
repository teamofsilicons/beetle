#if DEBUG
import SwiftUI
import WidgetKit

/// Debug builds only: every widget and the Live Activity on one page, as the home screen draws
/// them, to look at without placing each by hand. Launch with `-everywhere_gallery <page>`
/// (widgets, more, tinted, live, settings), or `-everywhere_ask <text|voice|plain>`.
@MainActor
enum EverywhereGallery {
    private static var window: UIWindow?

    static func openIfAsked() {
        let d = UserDefaults.standard
        if let ask = d.string(forKey: "everywhere_ask") {
            Task {
                try? await Task.sleep(nanoseconds: 1_500_000_000)
                switch ask {
                case "voice": Ask.summon(voice: true)
                case "plain": Ask.summon()
                case "send": Ask.summon(text: "What can you do?", send: true)
                default: Ask.summon(text: ask)
                }
            }
        }
        if let live = d.string(forKey: "everywhere_live") {
            Task {
                try? await Task.sleep(nanoseconds: 3_000_000_000)
                if live == "real" {
                    // The real thing: a message to Scout, and the wait the chat would note. Leave the app to see it.
                    let who = Beetle.repo.item("s:scout")?.who ?? Who(id: "si:scout", name: "Scout", kind: "silicon")
                    Working.expect(key: "s:scout", title: "Scout", who: who, of: Beetle.repo.owner)
                    _ = try? await Beetle.api.post("/api/silicons/scout/chat", JSON.of(["text": "Plan a weekend in Lisbon for me"]))
                } else if live == "cab" {
                    SiliconLive.demoCab()
                } else if live == "listed" {
                    // As Beetle would list one: started, changed, then gone, each as a fresh phone state.
                    let one = { (value: String, share: Double) in JSON.parse(#"{"lives":[{"key":"scout/order","id":"order","handle":"scout","chat":"s:scout","silicon":{"id":"si:scout","name":"Scout","kind":"silicon","seed":"scout-7"},"title":"Dinner from Toit","note":"","icon":"bowl-food","tone":"green","value":"\#(value)","label":"On its way","progress":\#(share),"progress_label":"Ravi · KA 01 2233","until":0,"updated_at":"\#(When.iso())"}]}"#)! }
                    // (Beetle's own answers at launch come first: a real one lists none, and would end it.)
                    try? await Task.sleep(nanoseconds: 9_000_000_000)
                    SiliconLive.adopt(one("12 min", 0.3), of: Beetle.repo.owner)
                    try? await Task.sleep(nanoseconds: 6_000_000_000)
                    SiliconLive.adopt(one("5 min", 0.75), of: Beetle.repo.owner)
                    try? await Task.sleep(nanoseconds: 30_000_000_000)
                    SiliconLive.adopt(JSON.parse(#"{"lives":[]}"#)!, of: Beetle.repo.owner)
                } else {
                    Working.demo()
                }
            }
        }
        guard let page = d.string(forKey: "everywhere_gallery") else { return }
        Task {
            for _ in 0..<100 {
                if let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first(where: { $0.activationState == .foregroundActive && !$0.windows.isEmpty }) {
                    let w = UIWindow(windowScene: scene)
                    w.windowLevel = .normal + 2
                    w.overrideUserInterfaceStyle = .light
                    w.rootViewController = UIHostingController(rootView: GalleryPage(page: page))
                    w.makeKeyAndVisible()
                    window = w
                    return
                }
                try? await Task.sleep(nanoseconds: 100_000_000)
            }
        }
    }
}

private func sampleWidget(_ fields: [String: JSON]) -> SiliconWidget {
    var all: [String: JSON] = ["handle": "scout", "chat": "s:scout", "silicon": JSON.of(["id": "si:scout", "name": "Scout", "kind": "silicon", "seed": "scout-7"])]
    for (k, v) in fields { all[k] = v }
    return SiliconWidget(JSON.object(all))
}

private struct GalleryPage: View {
    var page: String

    private var list: SiliconWidget {
        sampleWidget(["key": "scout/trip", "id": "trip", "title": "Lisbon trip", "icon": "airplane", "tone": "green", "note": "Fri 12 Dec",
                      "progress": 0.4, "progress_label": "Packed",
                      "rows": JSON.array([.of(["id": "a", "text": "Passport", "check": true]), .of(["id": "b", "text": "Book the airport taxi", "check": false]),
                                          .of(["id": "c", "text": "Charger", "check": false, "detail": "USB-C"]), .of(["id": "d", "text": "Check in online", "check": false]),
                                          .of(["id": "e", "text": "Water the plants", "check": false])]),
                      "buttons": JSON.array([.of(["id": "all", "label": "All packed", "icon": "check"]), .of(["id": "more", "label": "Add"])])])
    }

    private var countdown: SiliconWidget {
        sampleWidget(["key": "scout/launch", "id": "launch", "title": "Launch", "icon": "rocket", "tone": "purple", "label": "until we ship",
                      "countdown": .string(ISO8601DateFormatter().string(from: Date().addingTimeInterval(5 * 3600 + 720)))])
    }

    private var days: SiliconWidget {
        sampleWidget(["key": "scout/days", "id": "days", "title": "Mum’s birthday", "icon": "cake", "tone": "pink", "label": "to go",
                      "countdown": .string(ISO8601DateFormatter().string(from: Date().addingTimeInterval(16.4 * 86400)))])
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                switch page {
                case "more": more
                case "tinted": tinted
                case "live": live
                case "settings": VStack(spacing: 0) { EverywhereSection(show: .ask); EverywhereSection(show: .widgets) }.padding(.horizontal, 16)
                default: widgets
                }
            }
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity)
        }
        .background(page == "tinted" ? Color(hex: 0x24364F) : Color(hex: 0xE9EDF3))
    }

    @ViewBuilder private var widgets: some View {
        HStack(spacing: 14) {
            WidgetPreview(family: .systemSmall) { ChatsWidgetView(chats: ChatsWidgetView.sample, signedIn: true, family: .systemSmall) }
            WidgetPreview(family: .systemSmall) { UsageWidgetView(usage: UsageWidgetView.sample, signedIn: true, family: .systemSmall) }
        }
        WidgetPreview(family: .systemMedium) { ChatsWidgetView(chats: ChatsWidgetView.sample, signedIn: true, family: .systemMedium) }
        WidgetPreview(family: .systemLarge) { ChatsWidgetView(chats: ChatsWidgetView.sample, signedIn: true, family: .systemLarge) }
    }

    @ViewBuilder private var more: some View {
        HStack(spacing: 14) {
            WidgetPreview(family: .systemSmall) { SiliconWidgetView(kind: .made, widget: SiliconWidgetView.sample, family: .systemSmall, live: false) }
            WidgetPreview(family: .systemSmall) { SiliconWidgetView(kind: .made, widget: countdown, family: .systemSmall, live: false) }
        }
        WidgetPreview(family: .systemMedium) { SiliconWidgetView(kind: .made, widget: list, tapped: ["scout/trip/all"], family: .systemMedium, live: false) }
        WidgetPreview(family: .systemLarge) { SiliconWidgetView(kind: .made, widget: list, family: .systemLarge, live: false) }
        HStack(spacing: 14) {
            WidgetPreview(family: .systemSmall) { SiliconWidgetView(kind: .made, widget: days, family: .systemSmall, live: false) }
            WidgetPreview(family: .systemSmall) { SiliconWidgetView(kind: .none, family: .systemSmall) }
        }
        WidgetPreview(family: .systemMedium) { UsageWidgetView(usage: UsageWidgetView.sample, signedIn: true, family: .systemMedium) }
    }

    @ViewBuilder private var tinted: some View {
        Group {
            HStack(spacing: 14) {
                WidgetPreview(family: .systemSmall, dark: true) { ChatsWidgetView(chats: ChatsWidgetView.sample, signedIn: true, family: .systemSmall) }
                WidgetPreview(family: .systemSmall, dark: true) { UsageWidgetView(usage: UsageWidgetView.sample, signedIn: true, family: .systemSmall) }
            }
            WidgetPreview(family: .systemMedium, dark: true) { ChatsWidgetView(chats: ChatsWidgetView.sample, signedIn: true, family: .systemMedium) }
            WidgetPreview(family: .systemMedium, dark: true) { SiliconWidgetView(kind: .made, widget: list, family: .systemMedium, live: false) }
            HStack(spacing: 10) {
                WidgetPreview(family: .accessoryCircular, dark: true) { ChatsWidgetView(chats: ChatsWidgetView.sample, signedIn: true, family: .accessoryCircular) }
                WidgetPreview(family: .accessoryCircular, dark: true) { UsageWidgetView(usage: UsageWidgetView.sample, signedIn: true, family: .accessoryCircular) }
                WidgetPreview(family: .accessoryRectangular, dark: true) { ChatsWidgetView(chats: ChatsWidgetView.sample, signedIn: true, family: .accessoryRectangular).padding(8) }
            }
            HStack(spacing: 10) {
                WidgetPreview(family: .accessoryRectangular, dark: true) { UsageWidgetView(usage: UsageWidgetView.sample, signedIn: true, family: .accessoryRectangular).padding(8) }
                WidgetPreview(family: .accessoryRectangular, dark: true) { SiliconWidgetView(kind: .made, widget: SiliconWidgetView.sample, family: .accessoryRectangular, live: false).padding(8) }
            }
        }
        .environment(\.widgetRenderingMode, .accented)
    }

    @ViewBuilder private var live: some View {
        let a = WorkingAttributes(key: "s:scout", title: "Scout", seed: "scout-7", photo: nil, startedAt: Date().addingTimeInterval(-83))
        let states: [WorkingAttributes.ContentState] = [
            .init(),
            .init(label: "Searching flights to Lisbon", steps: 3, done: 2),
            .init(label: "Answered", steps: 4, done: 4, finished: true, answer: "Found three flights under $300. The 8:05 on Friday is the cheapest."),
        ]
        ForEach(Array(states.enumerated()), id: \.offset) { _, s in
            WorkingLockView(attributes: a, state: s, live: false)
                .background(Ui.background, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
                .padding(.horizontal, 14)
        }
        ForEach(Array(states.dropFirst().enumerated()), id: \.offset) { _, s in
            VStack(spacing: 8) {
                HStack(spacing: 10) {
                    WidgetFace(who: a.who, size: 44)
                    VStack(alignment: .leading, spacing: 0) {
                        widgetText(a.title, 16, 650, .white)
                        widgetText(s.finished ? "Answered" : WorkingLook.steps(s), 12.5, 450, .white.opacity(0.6))
                    }
                    Spacer()
                    if !s.finished { WorkingClock(since: a.startedAt, size: 17, color: WorkingLook.color(a, onDark: true), width: 62) }
                }
                WorkingIslandBottom(attributes: a, state: s, live: false)
            }
            .padding(16)
            .background(.black, in: RoundedRectangle(cornerRadius: 40, style: .continuous))
            .padding(.horizontal, 14)
        }
        Btn("Start a Live Activity", look: .secondary) { Working.demo() }.padding(.horizontal, 16)
        // What a silicon keeps there itself: a cab, a countdown, its last state.
        let cab = SiliconLiveAttributes(key: "demo/cab", chat: "s:scout", id: "si:scout", name: "Scout", seed: "scout-7")
        let made: [SiliconLiveAttributes.ContentState] = [
            .init(title: "Cab to the airport", icon: "taxi", tone: "amber", value: "4 min", label: "Arriving at the gate", progress: 0.6, progressLabel: "White Prius · KA 05 4821"),
            .init(title: "Flight to Lisbon", note: "Gate B12", icon: "airplane-tilt", tone: "blue", label: "Boarding closes", until: Date().addingTimeInterval(47 * 60).timeIntervalSince1970),
            .init(title: "Sourdough", note: "Second proof", tone: "green", value: "Step 3 of 5", progress: 0.5),
            .init(title: "Your cab is here", icon: "taxi", tone: "amber", label: "White Prius · KA 05 4821", progress: 1, ended: true),
        ]
        ForEach(Array(made.enumerated()), id: \.offset) { _, s in
            SiliconLiveLockView(attributes: cab, state: s)
                .background(Ui.background, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
                .padding(.horizontal, 14)
        }
        ForEach(Array(made.prefix(2).enumerated()), id: \.offset) { _, s in
            VStack(spacing: 8) {
                HStack(spacing: 10) {
                    SiliconLiveTile(attributes: cab, state: s, size: 44, onDark: true)
                    VStack(alignment: .leading, spacing: 0) {
                        widgetText(s.title, 16, 650, .white)
                        widgetText(SiliconLiveLook.sub(s), 12.5, 450, .white.opacity(0.6))
                    }
                    Spacer()
                    SiliconLiveValue(state: s, size: 20, color: SiliconLiveLook.color(s, onDark: true))
                }
                SiliconLiveIslandBottom(attributes: cab, state: s)
            }
            .padding(16)
            .background(.black, in: RoundedRectangle(cornerRadius: 40, style: .continuous))
            .padding(.horizontal, 14)
        }
        Btn("Start a silicon’s own", look: .secondary) { SiliconLive.demoCab() }.padding(.horizontal, 16)
    }
}
#endif
