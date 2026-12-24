import SwiftUI
import UIKit

struct SettingsScreen: View {
    private var repo = Beetle.repo
    @Environment(\.scenePhase) private var phase
    @State private var notifications = false
    @State private var ringHere = Beetle.prefs.ringHere ?? true
    @State private var signingOut = false
    @State private var confirmOut = false

    private var host: String {
        Beetle.api.base.replacingOccurrences(of: "https://", with: "").replacingOccurrences(of: "http://", with: "")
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

                SectionLabel("Your Home")
                Card {
                    if repo.me?.member == true {
                        ListRow("Usage", detail: "What’s left of each AI account", icon: Ph.gauge, chevron: true, action: { Beetle.nav.go(.usage) })
                    }
                    ListRow("Set up on a computer", detail: "Connecting AI accounts needs a browser", icon: Ph.desktop, chevron: true, divider: false, action: { Beetle.nav.go(.homeSetup) })
                }

                SectionLabel("This phone")
                Card {
                    ListRow("Notifications", detail: notifications ? "On for messages and calls" : "Off", icon: Ph.bell, trailing: {
                        Toggle("Notifications", isOn: Binding(get: { notifications }, set: { setNotifications($0) })).labelsHidden().tint(Ui.accent)
                    })
                    ListRow("Calls ring in Beetle", detail: ringHere ? "Answer calls here" : "Off", icon: Ph.phoneIncoming, trailing: {
                        Toggle("Calls ring in Beetle", isOn: Binding(get: { ringHere }, set: { on in
                            ringHere = on
                            Beetle.prefs.ringHere = on
                            Feel.tick()
                            // Whether this phone takes calls is part of what Beetle knows of it.
                            Beetle.phone.checkIn(force: true)
                        })).labelsHidden().tint(Ui.accent)
                    })
                    ListRow("Phone tools", detail: "What your silicons can do with this phone", icon: Ph.deviceMobile, chevron: true, divider: false, action: { Beetle.nav.go(.phoneTools) })
                }

                EverywhereSection()

                SectionLabel("About")
                Card {
                    ListRow("Beetle for iPhone", detail: "Version \(Config.version) · \(host)", icon: Ph.bugBeetle, divider: false)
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
        .navigationBarTitleDisplayMode(.large)
        .confirmationDialog("Sign out of Beetle on this iPhone?", isPresented: $confirmOut, titleVisibility: .visible) {
            Button("Sign out", role: .destructive) { signOut() }
            Button("Cancel", role: .cancel) {}
        }
        .task { await readNotifications() }
        // Back from the system's own settings: what was changed there shows here.
        .onChange(of: phase) { _, new in if new == .active { Task { await readNotifications() } } }
    }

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
