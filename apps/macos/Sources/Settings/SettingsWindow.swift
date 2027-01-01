import SwiftUI
import ServiceManagement

enum SettingsTab: String, CaseIterable, Identifiable {
    case general, notifications, storage, account
    var id: String { rawValue }
    var label: String { rawValue.capitalized }
    var icon: String { switch self { case .general: return Ph.gearSix; case .notifications: return Ph.bell; case .storage: return Ph.hardDrive; case .account: return Ph.user } }
}

@MainActor @Observable
final class SettingsPlace {
    static let shared = SettingsPlace()
    var tab: SettingsTab = .general
}

/// ⌘,: how Beetle behaves on this Mac. What silicons may do here has a page of its own in the
/// window (Computer Access), as has each silicon.
struct SettingsWindow: View {
    @Bindable private var place = SettingsPlace.shared

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 4) {
                ForEach(SettingsTab.allCases) { t in
                    let on = t == place.tab
                    Button { place.tab = t } label: {
                        VStack(spacing: 3) {
                            PhIcon(t.icon, size: 20, tint: on ? Ui.accent : Ui.secondary, fill: on)
                            Text(t.label).type(Txt.tiny.color(on ? Ui.accent : Ui.secondary))
                        }
                        .frame(width: 88, height: 48)
                    }
                    .buttonStyle(RowPress(radius: 10))
                    .background(on ? Ui.accentSubtle : .clear, in: Squircle(10))
                    .accessibilityAddTraits(on ? .isSelected : [])
                }
            }
            .frame(maxWidth: .infinity).padding(.top, 14).padding(.bottom, 10)
            .background(WindowDrag())
            .overlay(alignment: .bottom) { Ui.border.frame(height: 1) }
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    switch place.tab {
                    case .general: GeneralSettings()
                    case .notifications: NotificationSettings()
                    case .storage: ChatStorage()
                    case .account: AccountSettings()
                    }
                }
                .padding(.horizontal, 32).padding(.bottom, 28)
            }
        }
        .background(Ui.background)
        .background { Button("") { NSApp.keyWindow?.performClose(nil) }.keyboardShortcut(.cancelAction).opacity(0).accessibilityHidden(true) }
    }
}

private struct GeneralSettings: View {
    @Bindable private var prefs = Prefs.shared
    @State private var login = SMAppService.mainApp.status == .enabled
    @State private var shortcut = QuickKey.saved

    var body: some View {
        SectionLabel("Look")
        Card {
            ListRow("Appearance", divider: false) { } trailing: {
                Segments([("system", "As this Mac"), ("light", "Light"), ("dark", "Dark")], $prefs.appearance).onChange(of: prefs.appearance) { Appearance.apply() }
            }
        }
        SectionLabel("Writing")
        Card {
            ListRow("Return sends", detail: prefs.enterSends ? "Shift-Return starts a new line" : "Command-Return sends", divider: false) { } trailing: { Toggler("Return sends", on: $prefs.enterSends) }
        }
        SectionLabel("This Mac")
        Card {
            ListRow("Open at login", detail: "So silicons can reach this Mac and you hear from them") { } trailing: {
                Toggler("Open at login", on: Binding(get: { login }, set: { set(login: $0) }))
            }
            ListRow("Ask from anywhere", detail: "A shortcut that opens Beetle to write to someone", divider: false) { } trailing: { QuickKeyField(key: $shortcut) }
        }
    }

    private func set(login on: Bool) { LoginItem.set(on); login = LoginItem.on }
}

/// Beetle opening by itself when the person signs in to the Mac.
@MainActor
enum LoginItem {
    static var on: Bool { SMAppService.mainApp.status == .enabled }
    static func set(_ on: Bool) {
        do {
            if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
        } catch { Toast.show("macOS didn’t change that. Try System Settings, Login Items.") }
    }
}

private struct NotificationSettings: View {
    @Bindable private var prefs = Prefs.shared
    @State private var allowed: Bool?
    @State private var unasked = false

    var body: some View {
        Group {
            if allowed == false {
                HStack(spacing: 12) {
                    PhIcon(Ph.bellSlash, size: 20, tint: Ui.amber.ink)
                    Text(unasked ? "macOS hasn’t been asked to show Beetle’s notifications yet." : "macOS doesn’t show Beetle’s notifications.").type(Txt.body)
                    Spacer()
                    Btn(unasked ? "Allow" : "Open System Settings", look: .secondary) {
                        if unasked { Task { await Beetle.notifier.ask(); await look() } } else { NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.Notifications-Settings.extension")!) }
                    }
                }
                .padding(12).background(Ui.amber.tint, in: Shapes.control).padding(.top, 20)
            }
            SectionLabel("Messages")
            Card {
                ListRow("Notify me", detail: "While Beetle is behind another app or its window is closed") { } trailing: { Toggler("Notify me", on: $prefs.notify) }
                ListRow("Show the words") { } trailing: { Toggler("Show the words", on: $prefs.notifyWords) }
                ListRow("Sounds", divider: false) { } trailing: { Toggler("Sounds", on: $prefs.sounds) }
            }
            if let waits = Beetle.mac.phoneWaits {
                SectionLabel("Your phone")
                Card {
                    ListRow("Quiet my phone while I’m at a computer", detail: "Your phone stays quiet while you’re at a computer. What you haven’t read reaches it when you leave.", divider: false) { } trailing: {
                        Toggler("Quiet my phone while I’m at a computer", on: Binding { waits } set: { Beetle.mac.phone(waits: $0) })
                    }
                }
            }
            SectionLabel("Calls")
            Card {
                ListRow("Ring on this Mac", detail: Calls.ringInstalled && !Beetle.calls.ringsHere ? "The Silicon Ring app rings for you" : nil, divider: false) { } trailing: {
                    Toggler("Ring on this Mac", on: Binding { Beetle.calls.ringsHere } set: { prefs.ringHere = $0 })
                }
            }
        }
        .task { await look() }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in Task { await look() } }
    }

    private func look() async { allowed = await Beetle.notifier.allowed(); unasked = await Beetle.notifier.unasked() }
}

private struct AccountSettings: View {
    var body: some View {
        if let a = Beetle.repo.me?.account {
            HStack(spacing: 14) {
                Avatar(a.who, size: 56)
                VStack(alignment: .leading, spacing: 2) {
                    Text(a.who.label).type(Txt.heading)
                    Text(a.who.id).type(Txt.small).textSelection(.enabled)
                }
            }
            .padding(.top, 24)
            HStack { Btn("Sign out", look: .danger) { SignOut.ask() } }.padding(.top, 18).padding(.bottom, 14)
            AccessRow()
        } else {
            Text("Not signed in").type(Txt.small).padding(.top, 24)
        }
        SectionLabel("Beetle for Mac")
        Card {
            ListRow("Version \(Config.version)", detail: Config.baseURL == Config.live ? nil : Config.baseURL, divider: false) { } trailing: {
                Btn("Check for updates", look: .secondary) { Beetle.updates.check(told: true) }
            }
        }
    }
}
