import SwiftUI
import WidgetKit
import ActivityKit

/// A widget as the home screen draws it, in the app: the same view, on the same white card.
struct WidgetPreview<Content: View>: View {
    var family: WidgetFamily
    var scale: CGFloat = 1
    var dark = false
    @ViewBuilder var content: () -> Content

    static func size(_ family: WidgetFamily) -> CGSize {
        switch family {
        case .systemSmall: CGSize(width: 158, height: 158)
        case .systemMedium: CGSize(width: 338, height: 158)
        case .systemLarge: CGSize(width: 338, height: 354)
        case .accessoryCircular: CGSize(width: 72, height: 72)
        case .accessoryRectangular: CGSize(width: 160, height: 72)
        default: CGSize(width: 234, height: 26)
        }
    }

    var body: some View {
        let size = Self.size(family)
        content()
            .frame(width: size.width, height: size.height)
            .background(dark ? Color.white.opacity(0.1) : Ui.background)
            .clipShape(RoundedRectangle(cornerRadius: family == .accessoryCircular ? 36 : size.height < 100 ? 14 : 24, style: .continuous))
            .overlay { if !dark { RoundedRectangle(cornerRadius: 24, style: .continuous).strokeBorder(Ui.border, lineWidth: 1) } }
            .scaleEffect(scale)
            .frame(width: size.width * scale, height: size.height * scale)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// Settings: the ways Beetle shows up outside itself. Who answers "Ask" and where to summon it
/// from, the widgets (drawn here as they are on the home screen, with the carbon's own chats and
/// limits), the ones silicons made, and the Live Activity.
struct EverywhereSection: View {
    private var repo = Beetle.repo
    private var phone = Beetle.phone
    @State private var kinds: Set<String> = []
    @State private var placed: Set<String> = []
    @State private var howWidgets = false
    @State private var howAsk = false
    @Environment(\.scenePhase) private var phase

    init() {}

    var body: some View {
        let silicons = Ask.silicons()
        let answers = Ask.defaultSilicon()
        VStack(spacing: 0) {
            SectionLabel("Ask")
            Card {
                if let answers {
                    Menu {
                        ForEach(silicons) { item in
                            Button { Ask.pick(item) } label: {
                                if item.key == answers.key { Label(item.name, systemImage: "checkmark") } else { Text(item.name) }
                            }
                        }
                    } label: {
                        ListRow(answers.name, detail: "Answers when you ask", leading: { Avatar(answers.who, size: 36) }, trailing: {
                            if silicons.count > 1 { PhIcon(Ph.caretUpDown, size: 16, tint: Ui.faint) }
                        })
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .disabled(silicons.count < 2)
                    ListRow("Try it", icon: Ph.sparkle, iconTint: Ui.accent, chevron: true) { Ask.summon() }
                    ListRow("Where to ask from", detail: EverywhereDevice.actionButton ? "Siri, the Action button, Control Centre, the lock screen" : "Siri, Control Centre, the lock screen", icon: Ph.handTap, chevron: true, divider: false) { howAsk = true }
                } else {
                    ListRow("No silicons yet", detail: "Once you have one, you can ask it from anywhere on your phone.", icon: Ph.sparkle, divider: false)
                }
            }

            SectionLabel("Widgets")
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .top, spacing: 12) {
                    shown("Chats", BeetleWidgetKind.chats) {
                        WidgetPreview(family: .systemMedium, scale: 0.82) {
                            ChatsWidgetView(chats: chats, signedIn: true, family: .systemMedium)
                        }
                    }
                    shown("Limits", BeetleWidgetKind.usage) {
                        WidgetPreview(family: .systemSmall, scale: 0.82) {
                            UsageWidgetView(usage: usage, signedIn: true, family: .systemSmall)
                        }
                    }
                    ForEach(phone.state.widgets.prefix(4)) { w in
                        shown(w.title, placed.contains(w.key) ? BeetleWidgetKind.silicon : "") {
                            WidgetPreview(family: .systemSmall, scale: 0.82) {
                                SiliconWidgetView(kind: .made, widget: w, family: .systemSmall, live: false)
                            }
                        }
                    }
                }
            }
            .scrollClipDisabled()
            Card {
                ListRow("Add a widget", detail: EverywhereDevice.pad ? "Home screen, lock screen" : "Home screen, lock screen, StandBy", icon: Ph.squaresFour, chevron: true, divider: !phone.state.widgets.isEmpty) { howWidgets = true }
                let made = phone.state.widgets
                ForEach(Array(made.enumerated()), id: \.element.key) { i, w in
                    ListRow(w.title, detail: placed.contains(w.key) ? "From \(w.silicon?.label ?? w.handle) · On your home screen" : "From \(w.silicon?.label ?? w.handle)",
                            divider: i < made.count - 1,
                            action: { Beetle.nav.openChat(w.chat ?? "s:\(w.handle)") },
                            leading: { badge(w) },
                            trailing: { if placed.contains(w.key) { PhIcon(Ph.checkCircle, size: 18, tint: Ui.success) } })
                }
            }
            .padding(.top, 12)
            if phone.state.widgets.isEmpty {
                Text("Ask a silicon to make you a widget: a countdown, a list to tick off, the next bus. It keeps it current by itself.")
                    .type(Txt.small).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4).padding(.top, 8)
            }

            SectionLabel("While a silicon works")
            Card {
                let on = Working.enabled
                ListRow("Live Activity", detail: on ? (EverywhereDevice.island ? "Its steps on your lock screen and in the Dynamic Island, until it answers" : "Its steps on your lock screen, until it answers") : "Off for Beetle in Settings",
                        icon: Ph.pulse, iconTint: on ? Ui.accent : Ui.secondary, chevron: !on, divider: false,
                        action: on ? nil : { if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) } },
                        trailing: { if on { PhIcon(Ph.checkCircle, size: 18, tint: Ui.success) } })
            }
        }
        .task(id: phase) { await look() }
        .sheet(isPresented: $howWidgets) {
            SheetBody {
                how("Add a widget", [
                    (Ph.handTap, "Touch and hold the home screen, then tap Edit and Add Widget."),
                    (Ph.bugBeetle, "Pick Beetle: Chats, Limits, or Silicon widget."),
                    (Ph.squaresFour, "For a silicon’s widget, touch and hold it and tap Edit Widget to pick which one."),
                    (Ph.lockSimple, "The lock screen has them too: touch and hold it, then Customize."),
                    EverywhereDevice.pad ? (Ph.chatCircle, "On an iPad, Chats and a silicon’s widget also come extra large.") : nil,
                ].compactMap { $0 })
            }
        }
        .sheet(isPresented: $howAsk) {
            SheetBody {
                how("Ask from anywhere", [
                    (Ph.microphone, "Siri: “Ask \(answers?.name ?? "Scout") in Beetle”."),
                    EverywhereDevice.actionButton ? (Ph.deviceMobile, "Action button: Settings, Action Button, Controls, then Beetle’s Ask.") : nil,
                    (Ph.slidersHorizontal, EverywhereDevice.pad ? "Control Centre: add the Ask control." : "Control Centre and the lock screen: add the Ask control."),
                    (Ph.shareNetwork, "From another app: select, Share, Beetle."),
                    (Ph.appWindow, "Touch and hold Beetle’s icon."),
                ].compactMap { $0 })
            }
        }
    }

    private var chats: WidgetStore.Chats {
        let items = repo.items.filter { !$0.unfinished }
        let ask = Ask.defaultSilicon()
        return items.isEmpty ? ChatsWidgetView.sample : WidgetStore.chatsOf(items, ask: ask?.title, askKey: ask?.key)
    }

    private var usage: WidgetStore.Usage {
        guard let home = repo.home else { return UsageWidgetView.sample }
        let u = WidgetStore.usageOf(home, member: true)
        return u.bars.isEmpty ? UsageWidgetView.sample : u
    }

    private func shown<V: View>(_ name: String, _ kind: String, @ViewBuilder _ view: () -> V) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            view()
            HStack(spacing: 4) {
                Text(name).type(Txt.small.color(Ui.secondary)).lineLimit(1)
                if kinds.contains(kind) { PhIcon(Ph.checkCircle, size: 13, tint: Ui.success).accessibilityLabel("On your home screen") }
            }
            .padding(.leading, 4)
        }
    }

    private func badge(_ w: SiliconWidget) -> some View {
        let tone = widgetTone(w.tone)
        return PhIcon(Ph.named(w.icon) ?? Ph.squaresFour, size: 18, tint: tone.fill).frame(width: 36, height: 36).background(tone.tint, in: Squircle(9))
    }

    private func how(_ title: String, _ lines: [(String, String)]) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(title).type(Txt.title).padding(.bottom, 14)
            ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                HStack(alignment: .top, spacing: 12) {
                    PhIcon(line.0, size: 20, tint: Ui.accent).frame(width: 36, height: 36).background(Ui.accentSubtle, in: Squircle(9))
                    Text(line.1).type(Txt.body).frame(maxWidth: .infinity, alignment: .leading).padding(.top, 7)
                }
                .padding(.bottom, 12)
            }
        }
        .frame(maxWidth: 560, alignment: .leading)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 20).padding(.top, 22).padding(.bottom, 8)
    }

    private func look() async {
        kinds = await Bridge.placedKinds()
        placed = Set(await Bridge.placed())
    }
}

/// What this device has, so the words only promise what is there.
@MainActor
enum EverywhereDevice {
    static var pad: Bool { UIDevice.current.userInterfaceIdiom == .pad }

    private static let model: String = {
        if let sim = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] { return sim }
        var info = utsname()
        uname(&info)
        return withUnsafeBytes(of: &info.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
    }()

    /// iPhone 15 Pro and every iPhone since.
    static var actionButton: Bool {
        guard model.hasPrefix("iPhone"), let major = Int(model.dropFirst(6).prefix { $0.isNumber }) else { return false }
        return major >= 16
    }

    /// A phone whose screen starts under a Dynamic Island (its status bar is that tall).
    static var island: Bool {
        guard !pad else { return false }
        let top = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows).map(\.safeAreaInsets.top).max() ?? 0
        return top >= 51
    }
}
