import SwiftUI
import UIKit
import AVFoundation

/// One section of Settings, on a page of its own.
struct SettingsPartScreen: View {
    var part: SettingsPart

    var body: some View {
        switch part {
        case .home: HomeScreen()
        case .computer: PhoneToolsScreen()
        default:
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    switch part {
                    case .general: GeneralPart()
                    case .notifications: NotificationsPart()
                    case .calls: CallsPart()
                    case .storage: ChatStorage()
                    case .silicons: SiliconsPart()
                    case .widgets: EverywhereSection(show: .widgets)
                    case .account: AccountPart()
                    case .devices: DevicesPart()
                    case .updates: UpdatesPart()
                    default: HelpPart()
                    }
                }
                .padding(.horizontal, 14).padding(.bottom, 32)
            }
            .background(Ui.canvas)
            .navigationTitle(part.label)
            .navigationBarTitleDisplayMode(.inline)
        }
    }
}

// ---------- general ----------

private struct GeneralPart: View {
    private var repo: Repo { Beetle.repo }
    @State private var hidden = false

    var body: some View {
        EverywhereSection(show: .ask)
        SectionLabel("Chats")
        Card {
            ListRow("Hidden chats", detail: repo.hidden.isEmpty ? "None" : repo.hidden.count == 1 ? "1, kept out of your list" : "\(repo.hidden.count), kept out of your list", icon: Ph.eyeSlash, chevron: !repo.hidden.isEmpty, divider: false,
                    action: repo.hidden.isEmpty ? nil : { hidden = true })
        }
        .sheet(isPresented: $hidden) {
            PageSheet("Hidden chats") {
                Card {
                    if repo.hidden.isEmpty { ListRow("No hidden chats", divider: false) }
                    ForEach(repo.hidden) { item in
                        ListRow(item.name, divider: item.id != repo.hidden.last?.id, leading: { Avatar(item.who, size: 36, group: item.isGroup) }, trailing: {
                            Btn("Restore", look: .secondary) { Feel.tap(); repo.setHidden(item, false) }
                        })
                    }
                }
                .padding(14)
            }
        }
    }
}

// ---------- notifications ----------

private struct NotificationsPart: View {
    private var repo: Repo { Beetle.repo }
    @State private var on = false
    /// The chats that were muted when the page opened: one that is turned on again stays in sight.
    @State private var muted: [String] = []
    @Environment(\.scenePhase) private var phase

    private var quiet: String { "Quiet my \(Device.isPad ? "phone and iPad" : "phone") while I’m at a computer" }

    var body: some View {
        SectionLabel("Messages and calls")
        Card {
            ListRow("Notifications", detail: on ? "On for messages and calls" : "Off", icon: Ph.bell, divider: on, trailing: {
                Toggler("Notifications", on: Binding(get: { on }, set: { set($0) }))
            })
            if on {
                ListRow("Sounds, previews and banners", detail: "In iOS Settings, for Beetle", icon: Ph.slidersHorizontal, chevron: true, divider: false) { Self.system() }
            }
        }
        // For the carbon, not this device: it holds for each phone of theirs.
        if on, let waits = Beetle.phone.state.waits {
            Card {
                ListRow(quiet, detail: Device.isPad ? "What you haven’t read reaches them when you leave. Beside your phone, this iPad is always quiet." : "Your phone stays quiet while you’re at a computer. What you haven’t read reaches it when you leave.", icon: Ph.moon, divider: false, trailing: {
                    Toggler(quiet, on: Binding(get: { waits }, set: { on in Feel.tick(); Task { await Beetle.phone.setWaits(on) } }))
                })
            }
            .padding(.top, 14)
        }
        let chats = repo.items.filter { $0.muted || muted.contains($0.key) }
        SectionLabel("Muted chats")
        Card {
            if chats.isEmpty { ListRow("None", detail: "A chat’s own page has its switch", icon: Ph.bellSlash, divider: false) }
            ForEach(chats) { item in
                ListRow(item.name, divider: item.id != chats.last?.id, leading: { Avatar(item.who, size: 36, group: item.isGroup) }, trailing: {
                    Toggler("Mute \(item.name)", on: Binding(get: { item.muted }, set: { on in Feel.tick(); repo.mute(item.key, on) }))
                })
            }
        }
        .onAppear { muted = repo.items.filter(\.muted).map(\.key) }
        // Back from the system's own settings: what was changed there shows here.
        .task(id: phase) { let now = await Beetle.notifier.allowed(); if now != on { withAnimation(.snappy(duration: 0.2)) { on = now } } }
    }

    private static func system() { if let url = URL(string: UIApplication.openNotificationSettingsURLString) { UIApplication.shared.open(url) } }

    /// The first time, the system asks; after that the answer is changed in the system's own settings.
    private func set(_ want: Bool) {
        Feel.tick()
        guard want, !Beetle.prefs.notifyAsked else { Self.system(); return }
        Task {
            let ok = await Beetle.notifier.ask()
            Beetle.prefs.notifyAsked = true
            withAnimation(.snappy(duration: 0.2)) { on = ok }
            Push.refresh()
            Beetle.phone.checkIn(force: true)
        }
    }
}

// ---------- calls ----------

private struct CallsPart: View {
    @State private var rings = Beetle.calls.ringsHere
    @State private var tick = 0
    @Environment(\.scenePhase) private var phase

    var body: some View {
        SectionLabel("Ringing")
        Card {
            ListRow("Calls ring in Beetle", detail: rings ? "Answer calls here" : Calls.ringInstalled ? "The Silicon Ring app rings for you" : "Off", icon: Ph.phoneIncoming, divider: false, trailing: {
                Toggler("Calls ring in Beetle", on: Binding(get: { rings }, set: { on in
                    rings = on
                    // As it would be anyway: left to follow Silicon Ring's app.
                    Beetle.prefs.ringHere = on == Beetle.calls.ringsHereAnyway ? nil : on
                    Feel.tick()
                    // Whether this phone takes calls is part of what Beetle knows of it.
                    Beetle.calls.publishToken()
                    Beetle.phone.checkIn(force: true)
                }))
            })
        }
        SectionLabel("What a call may use")
        Card {
            permission("Microphone", Ph.microphone, AVCaptureDevice.authorizationStatus(for: .audio), "Asked with your first call") { AVCaptureDevice.requestAccess(for: .audio) { _ in Task { @MainActor in tick += 1 } } }
            permission("Camera", Ph.videoCamera, AVCaptureDevice.authorizationStatus(for: .video), "Asked when you first turn it on", last: true) { AVCaptureDevice.requestAccess(for: .video) { _ in Task { @MainActor in tick += 1 } } }
        }
        .id(tick)
        .onChange(of: phase) { _, now in if now == .active { tick += 1; rings = Beetle.calls.ringsHere } }
    }

    private func permission(_ name: String, _ icon: String, _ is: AVAuthorizationStatus, _ later: String, last: Bool = false, ask: @escaping () -> Void) -> some View {
        ListRow(name, detail: `is` == .authorized ? nil : `is` == .notDetermined ? later : "Off for Beetle in iOS Settings", icon: icon, divider: !last, trailing: {
            switch `is` {
            case .authorized: Badge("On", tone: Ui.green)
            case .notDetermined: Btn("Allow", look: .secondary) { Feel.tap(); ask() }
            default: Btn("Settings", look: .secondary) { if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) } }
            }
        })
    }
}

// ---------- your silicons ----------

private struct SiliconsPart: View {
    private var repo: Repo { Beetle.repo }

    var body: some View {
        let mine = repo.silicons.filter { $0.role != "guest" }, live = mine.filter { $0.stage == "deployed" }, begun = mine.filter { $0.stage != "deployed" }
        let others = repo.items.filter { $0.key.hasPrefix("s:") && $0.role == "guest" }
        if repo.me?.member == true {
            Card {
                ListRow("New silicon", icon: Ph.plus, iconTint: Ui.accent, chevron: true) { Beetle.nav.go(.newSilicon(resume: nil)) }
                ListRow("Bring one you already have", detail: "One of your account that isn’t on this Beetle yet", icon: Ph.arrowSquareIn, iconTint: Ui.accent, chevron: true, divider: false) { Feel.tap(); BringSilicon.wanted = true; Beetle.nav.go(.newSilicon(resume: nil)) }
            }
            .padding(.top, 14)
        }
        if !live.isEmpty {
            SectionLabel("Each opens its own settings")
            Card {
                ForEach(live) { s in
                    let st = s.status?.state
                    ListRow(s.name, detail: s.description?.nilIfBlank ?? s.id, chevron: true, divider: s.id != live.last?.id, action: { Beetle.nav.go(.info("s:\(s.handle)")) }, leading: { Avatar(s.who, size: 38) }, trailing: {
                        if let st, st != "running" { Badge(SiliconWords.state(st), tone: st == "crashed" ? Ui.coral : Ui.amber) } else if s.raw["pending"].bool { Badge("Waits for a restart", tone: Ui.blue) }
                    })
                }
            }
        }
        if !begun.isEmpty {
            SectionLabel("Not finished")
            Card {
                ForEach(begun) { s in
                    ListRow(s.name, detail: "Made, but not started yet", chevron: true, divider: s.id != begun.last?.id, action: { Beetle.nav.go(.newSilicon(resume: s.handle)) }, leading: { Avatar(s.who, size: 38) })
                }
            }
        }
        if !others.isEmpty {
            SectionLabel("Shared with you")
            Card {
                ForEach(others) { s in
                    ListRow(s.name, detail: s.accountId, chevron: true, divider: s.id != others.last?.id, action: { Beetle.nav.go(.info(s.key)) }, leading: { Avatar(s.who, size: 38) })
                }
            }
        }
        if mine.isEmpty && others.isEmpty && repo.me?.member != true { Empty(Ph.robot, "No silicons yet", "Ones somebody shares with you show here.").padding(.top, 30) }
        Color.clear.frame(height: 0)
            .task { await repo.loadSilicons() }
    }
}

// ---------- account ----------

private struct AccountPart: View {
    private var repo: Repo { Beetle.repo }
    @State private var leaving = false
    @State private var confirm = false

    var body: some View {
        if let a = repo.me?.account {
            VStack(spacing: 0) {
                Avatar(a.who, size: 84)
                Text(verbatim: a.name).type(Txt.heading).padding(.top, 12)
                Text(verbatim: a.id).type(Txt.small).padding(.top, 1)
            }
            .frame(maxWidth: .infinity).padding(.top, 22).padding(.bottom, 18).accessibilityElement(children: .combine)
            Card {
                ListRow("Copy my id", detail: "What somebody finds you with", icon: Ph.copy, divider: accounts != nil) { UIPasteboard.general.string = a.id; Feel.tap(); Toast.show("Id copied") }
                if let accounts { ListRow("Change my name and photo", detail: "On Silicon Accounts, for every app you sign in to with it", icon: Ph.identificationCard, chevron: true, divider: false) { ChatText.browser(accounts) } }
            }
        }
        AccessRow().padding(.top, 14)
        let apps = Access.shared.apps.apps.keys.sorted()
        if !apps.isEmpty {
            SectionLabel("What your sign-in may use")
            Card {
                ForEach(apps, id: \.self) { app in
                    let s = Access.shared.state(app)
                    ListRow(Access.shared.apps.name(app), divider: app != apps.last, trailing: {
                        switch s {
                        case .allowed: Badge("Yes", tone: Ui.green)
                        case .denied: Badge("Turned down")
                        case .notAsked: Badge("Not yet", tone: Ui.amber)
                        case .unavailable: Badge("Not answering", tone: Ui.amber)
                        }
                    })
                }
            }
        }
        Card {
            ListRow(leaving ? "Signing out…" : "Sign out", icon: Ph.signOut, danger: true, divider: false, action: { if !leaving { confirm = true } }, trailing: { if leaving { Dots() } })
        }
        .padding(.top, 22)
        .task { await Access.shared.load() }
        .confirmationDialog("Sign out of Beetle on this \(Device.kind)?", isPresented: $confirm, titleVisibility: .visible) {
            Button("Sign out", role: .destructive) {
                leaving = true
                // Forgets the phone's registration, the sign-in and everything kept of it (Repo.forget tells every part).
                Task { await repo.signOut(); leaving = false }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Signing out deletes unsynced drafts and unsent messages from this \(Device.noun). Synced drafts stay in your account.")
        }
    }

    private var accounts: URL? { repo.me?.host.accountsUrl.flatMap(URL.init(string:)).flatMap { $0.scheme == "https" ? $0 : nil } }
}

// ---------- devices ----------

private struct DevicesPart: View {
    private var phone: Phone { Beetle.phone }
    private var computers: Computers { Computers.shared }

    var body: some View {
        let all = phone.state.devices.sorted { ($0.this ? 0 : 1) < ($1.this ? 0 : 1) }, s = computers.state
        ForEach(s.asking) { w in ComputerAskCard(work: w).padding(.top, 14) }
        SectionLabel("Where you use Beetle")
        Card {
            if all.isEmpty { ListRow(Device.this, detail: "On", icon: Ph.deviceMobile, divider: false) }
            ForEach(all) { d in
                ListRow(d.name, detail: d.this ? "This one" : ComputersScreen.words(d), icon: d.computer ? computerIcon(d) : Ph.deviceMobile, chevron: true, divider: d.id != all.last?.id, action: {
                    Feel.tap(); if d.this { Beetle.nav.settings(.computer) } else { Beetle.nav.go(.device(d.id)) }
                })
            }
        }
        Text("Each opens what your silicons may do there.").type(Txt.small).padding(.horizontal, 4).padding(.top, 8)
        // Only for who has Beetle on a computer.
        if !s.computers.isEmpty {
            SectionLabel("Your computers")
            Card {
                ListRow("What silicons do on them", detail: s.going.isEmpty ? "Nothing runs now" : "\(s.going.count) running now", icon: Ph.terminalWindow, chevron: true) { Beetle.nav.go(.computers) }
                ListRow("Everything silicons asked for", icon: Ph.clockCounterClockwise, chevron: true, divider: false) { Beetle.nav.go(.computerLog) }
            }
        } else {
            Text("With Beetle on a Mac or a PC, your silicons can work there too: run commands, open files, look at the screen. What they may do is chosen on that computer.").type(Txt.small).padding(.horizontal, 4).padding(.top, 14)
        }
        Color.clear.frame(height: 0).task { async let a: Void = phone.sync(); async let b: Void = computers.load(); _ = await (a, b) }
    }
}

// ---------- help ----------

private struct HelpPart: View {
    private func page(_ path: String) { if let u = URL(string: Beetle.api.base + path) { ChatText.browser(u) } }

    var body: some View {
        SectionLabel("Learn")
        Card {
            ListRow("Everything Beetle can do", detail: "With what is new marked", icon: Ph.sparkle, chevron: true) { page("/all-features") }
            ListRow("Guides", icon: Ph.bookOpenText, chevron: true, divider: false) { page("/guides") }
        }
        SectionLabel("Ask")
        Card {
            ListRow("Ask one of your silicons", detail: "They know what Beetle can do, and can do most of it for you", icon: Ph.chatCircle, chevron: true, divider: false) { Ask.summon() }
        }
        SectionLabel("Only on a computer")
        Card {
            ListRow("Commands and files of that computer", detail: "Beetle for Mac and Windows, Settings, Computer use", icon: Ph.terminalWindow)
            ListRow("Opening at login, and the shortcut", detail: "Beetle for Mac and Windows, Settings, General", icon: Ph.command, divider: false)
        }
    }
}
