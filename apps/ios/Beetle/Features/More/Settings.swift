import SwiftUI
import UIKit

struct SettingsScreen: View {
    private var repo = Beetle.repo
    @Environment(\.scenePhase) private var phase
    @State private var notifications = false
    @State private var ringHere = Beetle.calls.ringsHere
    @State private var signingOut = false
    @State private var confirmOut = false
    @State private var storage = false

    private var host: String {
        Beetle.api.base.replacingOccurrences(of: "https://", with: "").replacingOccurrences(of: "http://", with: "")
    }

    private var computers: Computers { Computers.shared }

    private var computerWords: String {
        let s = computers.state
        if !s.asking.isEmpty { return "\(s.asking.count == 1 ? "Something waits" : "\(s.asking.count) things wait") for you" }
        return s.going.isEmpty ? "What silicons do on them" : "\(s.going.count) running now"
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if let a = repo.me?.account {
                    Card {
                        ListRow(a.name, detail: a.id, divider: false, leading: { Avatar(a.who, size: 44) })
                    }
                    .padding(.top, 8)
                    .contextMenu {
                        Button { UIPasteboard.general.string = a.id; Toast.show("Id copied") } label: { Label("Copy id", systemImage: "doc.on.doc") }
                    }
                }

                AccessRow().padding(.top, 16)
                SectionLabel("Your Home")
                Card {
                    if repo.me?.member == true {
                        ListRow("Usage", detail: "What’s left of each AI account", icon: Ph.gauge, chevron: true, action: { Beetle.nav.go(.usage) })
                    }
                    if repo.homeHasAccounts {
                        ListRow("Home", detail: "The AI accounts your silicons think with", icon: Ph.houseSimple, chevron: true, divider: false, action: { HomePage.open() })
                    } else {
                        ListRow("Set up on a computer", detail: "Connecting AI accounts needs a browser", icon: Ph.desktop, chevron: true, divider: false, action: { Beetle.nav.go(.homeSetup) })
                    }
                }

                SectionLabel(Device.this)
                Card {
                    ListRow("Storage", icon: Ph.hardDrive, chevron: true, action: { storage = true })
                    ListRow("Notifications", detail: notifications ? "On for messages and calls" : "Off", icon: Ph.bell, trailing: {
                        Toggle("Notifications", isOn: Binding(get: { notifications }, set: { setNotifications($0) })).labelsHidden().tint(Ui.accent)
                    })
                    // For the carbon, not this device: it holds for each phone of theirs.
                    if notifications, let waits = Beetle.phone.state.waits {
                        ListRow(quietWords, detail: Device.isPad ? "What you haven’t read reaches them when you leave. Beside your phone, this iPad is always quiet." : "Your phone stays quiet while you’re at a computer. What you haven’t read reaches it when you leave.", icon: Ph.moon, trailing: {
                            Toggle(quietWords, isOn: Binding(get: { waits }, set: { on in Feel.tick(); Task { await Beetle.phone.setWaits(on) } })).labelsHidden().tint(Ui.accent)
                        })
                    }
                    ListRow("Calls ring in Beetle", detail: ringHere ? "Answer calls here" : "Off", icon: Ph.phoneIncoming, trailing: {
                        Toggle("Calls ring in Beetle", isOn: Binding(get: { ringHere }, set: { on in
                            ringHere = on
                            // As it would be anyway: left to follow Silicon Ring's app.
                            Beetle.prefs.ringHere = on == Beetle.calls.ringsHereAnyway ? nil : on
                            Feel.tick()
                            // Whether this phone takes calls is part of what Beetle knows of it.
                            Beetle.calls.publishToken()
                            Beetle.phone.checkIn(force: true)
                        })).labelsHidden().tint(Ui.accent)
                    })
                    ListRow("Phone tools", detail: "What your silicons can do with this \(Device.noun)", icon: Ph.deviceMobile, chevron: true, divider: !computers.state.computers.isEmpty, action: { Beetle.nav.go(.phoneTools) })
                    // Only for who has Beetle on a computer.
                    if !computers.state.computers.isEmpty {
                        ListRow("Computers", detail: computerWords, icon: Ph.laptop, chevron: true, divider: false, action: { Beetle.nav.go(.computers) })
                    }
                }

                EverywhereSection()

                SectionLabel("About")
                Card {
                    ListRow("Beetle for \(Device.kind)", detail: "Version \(Config.version) (\(Config.build)) · \(host)", icon: Ph.bugBeetle, divider: false)
                }

                Card {
                    ListRow(signingOut ? "Signing out…" : "Sign out", icon: Ph.signOut, danger: true, divider: false, action: { if !signingOut { confirmOut = true } }, trailing: {
                        if signingOut { Dots() }
                    })
                }
                .padding(.top, 22)
            }
            .padding(.horizontal, 14).padding(.bottom, 32)
        }
        .background(Ui.canvas)
        .navigationTitle("Settings")
        .navigationDestination(isPresented: $storage) {
            ScrollView { ChatStorage().padding(.horizontal,14).padding(.bottom,32) }
                .background(Ui.canvas).navigationTitle("Storage")
        }
        .navigationBarTitleDisplayMode(Beetle.nav.wide ? .inline : .large)
        .confirmationDialog("Sign out of Beetle on this \(Device.kind)?", isPresented: $confirmOut, titleVisibility: .visible) {
            Button("Sign out", role: .destructive) { signOut() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Signing out deletes unsynced drafts and unsent messages from this \(Device.noun). Synced drafts stay in your account.")
        }
        .task { await readNotifications() }
        .task { if repo.me?.member == true { _ = await repo.loadHome() } }
        // Back from the system's own settings: what was changed there shows here.
        .onChange(of: phase) { _, new in if new == .active { Task { await readNotifications() } } }
    }

    private var quietWords: String { "Quiet my \(Device.isPad ? "phone and iPad" : "phone") while I’m at a computer" }

    private func readNotifications() async {
        let on = await Beetle.notifier.allowed()
        if on != notifications { withAnimation(.snappy(duration: 0.2)) { notifications = on } }
    }

    /// The first time, the system asks; after that the answer is changed in the system's own settings.
    private func setNotifications(_ on: Bool) {
        Feel.tick()
        if on && !Beetle.prefs.notifyAsked {
            Task {
                let ok = await Beetle.notifier.ask()
                Beetle.prefs.notifyAsked = true
                withAnimation(.snappy(duration: 0.2)) { notifications = ok }
                Push.refresh()
                Beetle.phone.checkIn(force: true)
            }
        } else if let url = URL(string: UIApplication.openNotificationSettingsURLString) {
            UIApplication.shared.open(url)
        }
    }

    private func signOut() {
        signingOut = true
        Task {
            // Forgets the phone's registration, the sign-in and everything kept of it (Repo.forget tells every part).
            await Beetle.repo.signOut()
            signingOut = false
        }
    }
}


/// The server advertises a release only after it is available from the configured Apple link.
/// TestFlight often has several builds under one marketing version.
struct AppUpdate: Equatable {
    let url: URL
    let version: String
    let build: Int

    init?(_ links: JSON, installed: String, build current: Int, os: String) {
        func components(_ value: String) -> [Int]? {
            let parts = value.split(separator: ".", omittingEmptySubsequences: false)
            guard (1...3).contains(parts.count), parts.allSatisfy({ !$0.isEmpty && $0.allSatisfy({ $0.isASCII && $0.isNumber }) }) else { return nil }
            let numbers = parts.compactMap { Int($0) }
            guard numbers.count == parts.count else { return nil }
            return numbers + Array(repeating: 0, count: 3 - parts.count)
        }
        let release = links["iosRelease"]
        guard let link = URL(string: links.s("ios")), link.scheme == "https",
              ["apps.apple.com", "testflight.apple.com"].contains(link.host?.lowercased() ?? ""),
              link.user == nil, link.password == nil, link.port == nil, link.path.count > 1,
              let latest = components(release.s("versionName")), let here = components(installed),
              let code = Int(release.s("versionCode")), code > 0,
              here.lexicographicallyPrecedes(latest) || (here == latest && current > 0 && code > current) else { return nil }
        if let minimum = release.so("minOS") {
            guard let system = components(os), let required = components(minimum), !system.lexicographicallyPrecedes(required) else { return nil }
        }
        url = link
        version = release.s("versionName")
        build = code
    }
}

@MainActor
@Observable
private final class AppUpdates {
    static let shared = AppUpdates()
    private(set) var available: AppUpdate?
    private var dismissed: AppUpdate?
    private var checked = Date.distantPast

    func check() async {
        guard Date().timeIntervalSince(checked) > 3600 else { return }
        checked = Date()
        guard let links = try? await Beetle.api.get("/api/get"), !Task.isCancelled else { checked = .distantPast; return }
        let update = AppUpdate(links, installed: Config.version, build: Config.build, os: UIDevice.current.systemVersion)
        available = update == dismissed ? nil : update
    }

    func dismiss() {
        dismissed = available
        available = nil
    }
}

struct AppUpdateBanner: View {
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    private let updates = AppUpdates.shared

    var body: some View {
        VStack(spacing: 0) {
            if let update = updates.available {
                HStack(spacing: 6) {
                    Button { openURL(update.url) } label: {
                        HStack(spacing: 12) {
                            PhIcon(Ph.downloadSimple, size: 22, tint: Ui.accent)
                            VStack(alignment: .leading, spacing: 1) {
                                Text("Update Beetle").type(Txt.label.color(Ui.accentStrong))
                                Text("Version \(update.version) (build \(update.build)) is available")
                                    .type(Txt.small.color(Ui.accentStrong))
                            }
                            Spacer(minLength: 0)
                        }
                        .padding(.leading, 14).padding(.vertical, 12)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    IconBtn(Ph.x, "Dismiss update", tint: Ui.accentStrong) { updates.dismiss() }
                }
                .background(Ui.accentSubtle, in: Shapes.container)
                .padding(.horizontal, 14).padding(.vertical, 8)
            }
        }
        .task(id: phase) { if phase == .active { await updates.check() } }
    }
}
