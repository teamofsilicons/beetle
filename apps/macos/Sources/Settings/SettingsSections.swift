import AVFoundation
import ServiceManagement
import SwiftUI

// What stands in the sections of Settings that have no page of their own: a row for each setting, with what it does.

struct GeneralSettings: View {
    @Bindable private var prefs = Prefs.shared
    @State private var login = LoginItem.on
    @State private var shortcut = QuickKey.saved

    var body: some View {
        SectionLabel("Look")
        Card {
            ListRow("Appearance", detail: "Light, dark, or as this Mac is") { } trailing: {
                Segments([("system", "As this Mac"), ("light", "Light"), ("dark", "Dark")], $prefs.appearance).onChange(of: prefs.appearance) { Appearance.apply() }
            }.setting("look")
            ListRow("Text size", detail: "Of the words in your chats", divider: false) { } trailing: {
                Segments(ChatSize.allCases.map { ($0, $0.label) }, Binding { prefs.chatSize } set: { ChatSize.use($0) })
            }.setting("text")
        }
        SectionLabel("Writing")
        Card {
            ListRow("Return sends", detail: prefs.enterSends ? "Shift-Return starts a new line" : "Return starts a new line, Command-Return sends", divider: false) { } trailing: { Toggler("Return sends", on: $prefs.enterSends) }.setting("enter")
        }
        SectionLabel("This Mac")
        Card {
            ListRow("Open at login", detail: "So silicons can reach this Mac and you hear from them") { } trailing: {
                Toggler("Open at login", on: Binding(get: { login }, set: { LoginItem.set($0); login = LoginItem.on }))
            }.setting("login")
            ListRow("Ask from anywhere", detail: "A shortcut that opens Beetle to write to someone") { } trailing: { QuickKeyField(key: $shortcut) }.setting("ask")
            ListRow("Keyboard shortcuts", detail: "Every key Beetle knows", chevron: true, divider: false, action: { SettingsPlace.shared.show(SettingsSpot(.help), at: "shortcuts") })
        }
    }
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

struct NotificationSettings: View {
    @Bindable private var prefs = Prefs.shared
    @State private var allowed: Bool?
    @State private var unasked = false
    @State private var every = false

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
            SectionLabel("On this Mac")
            Card {
                ListRow("Notify me", detail: "While Beetle is behind another app or its window is closed") { } trailing: { Toggler("Notify me", on: $prefs.notify) }.setting("notify")
                ListRow("Show what they say", detail: "Off: only who wrote") { } trailing: { Toggler("Show what they say", on: $prefs.notifyWords) }.setting("words")
                ListRow("Sounds", detail: "When a message comes in") { } trailing: { Toggler("Sounds", on: $prefs.sounds) }.setting("sound")
                ListRow("Quiet hours", detail: "Messages come without a sound or a banner. Calls, and questions that wait for you, still do.", divider: prefs.still.on) { } trailing: { Toggler("Quiet hours", on: $prefs.still.on) }.setting("still")
                if prefs.still.on {
                    ListRow("From and to", detail: MacQuiet.now ? "Quiet now" : nil, divider: false) { } trailing: {
                        HStack(spacing: 8) { time($prefs.still.from, "From"); Text("to").type(Txt.small); time($prefs.still.to, "To") }
                    }
                }
            }
            if let waits = Beetle.mac.phoneWaits {
                SectionLabel("Your phone")
                Card {
                    ListRow("Keep my phone quiet while I’m at a computer", detail: "What you haven’t read reaches it when you leave", divider: false) { } trailing: {
                        Toggler("Keep my phone quiet while I’m at a computer", on: Binding { waits } set: { Beetle.mac.phone(waits: $0) })
                    }.setting("phone")
                }
            }
            chats
        }
        .task { await look() }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in Task { await look() } }
    }

    @ViewBuilder private var chats: some View {
        let all = Beetle.repo.items.filter { !$0.unfinished && !$0.request }
        let wanted = SettingsPlace.shared.pointed?.hasPrefix("chat-") == true
        let shown = every || wanted ? all : Array(all.prefix(10))
        if !all.isEmpty {
            SectionLabel("Each chat")
            Card {
                ForEach(shown) { it in
                    ListRow(it.name, divider: it.id != shown.last?.id) { Avatar(it.who, size: 28, group: it.isGroup) } trailing: {
                        Toggler("Notify me of \(it.name)", on: Binding { !(Beetle.repo.item(it.key)?.muted ?? false) } set: { Beetle.repo.mute(it.key, !$0) })
                    }.setting("chat-\(it.key)")
                }
            }
            if shown.count < all.count { Btn("Show all \(all.count)", look: .ghost) { every = true }.padding(.top, 6) }
            Text("A chat that is off says nothing on any of your devices. It still counts what’s new, and calls still ring.").type(Txt.small).fixedSize(horizontal: false, vertical: true).padding(.leading, 4).padding(.top, 8)
                .onAppear { if wanted { every = true } }
        }
    }

    private func time(_ minutes: Binding<Int>, _ label: String) -> some View {
        DatePicker(label, selection: Binding {
            Calendar.current.date(bySettingHour: minutes.wrappedValue / 60, minute: minutes.wrappedValue % 60, second: 0, of: Date()) ?? Date()
        } set: {
            let c = Calendar.current.dateComponents([.hour, .minute], from: $0)
            minutes.wrappedValue = (c.hour ?? 0) * 60 + (c.minute ?? 0)
        }, displayedComponents: .hourAndMinute).labelsHidden().datePickerStyle(.field).fixedSize()
    }

    private func look() async { allowed = await Beetle.notifier.allowed(); unasked = await Beetle.notifier.unasked() }
}

struct CallSettings: View {
    @Bindable private var prefs = Prefs.shared
    @State private var again = 0

    var body: some View {
        let who = Beetle.store.owner, agreed = prefs.agreedToCalls(who)
        SectionLabel("On this Mac")
        Card {
            ListRow("Ring on this Mac", detail: Calls.ringInstalled && !Beetle.calls.ringsHere ? "The Silicon Ring app rings for you" : "Off: a call rings on your other devices", divider: false) { } trailing: {
                Toggler("Ring on this Mac", on: Binding { Beetle.calls.ringsHere } set: { prefs.ringHere = $0 })
            }.setting("rings")
        }
        SectionLabel("Camera and microphone")
        Card {
            sense(.audio, "Microphone", Ph.microphone, "Privacy_Microphone", divider: true)
            sense(.video, "Camera", Ph.videoCamera, "Privacy_Camera", divider: false)
        }.setting("camera")
        SectionLabel("Recording")
        Card {
            ListRow("Calls are recorded and transcribed", detail: agreed ? "You said yes to this, and to silicons seeing your video while your camera is on." : "Beetle tells you all of it before your first call, and asks.", divider: false) { } trailing: {
                if agreed { Btn("Ask me again", look: .secondary) { prefs.agreeToCalls(who, false); again += 1; Toast.show("Beetle asks you again before your next call.") } }
            }.setting("recording")
        }
        .id(again)
    }

    private func sense(_ kind: AVMediaType, _ name: String, _ icon: String, _ pane: String, divider: Bool) -> some View {
        let s = AVCaptureDevice.authorizationStatus(for: kind)
        return ListRow(name, detail: s == .authorized ? "macOS lets Beetle use it in a call" : s == .notDetermined ? "macOS asks you at the first call" : "macOS doesn’t let Beetle use it", icon: icon, divider: divider) { } trailing: {
            if s == .denied || s == .restricted { Btn("Open System Settings", look: .secondary) { Permission.settings(pane) } }
        }
    }
}

struct StorageSettings: View {
    @State private var saving = false
    var body: some View {
        ChatStorage().setting("kept")
        SectionLabel("Your chats")
        Card { ListRow("Save a chat as a file", detail: "Every message in it, to read or to keep", icon: Ph.downloadSimple, chevron: true, divider: false, action: { saving = true }).setting("save") }
            .beetleSheet(isPresented: $saving, width: 420) { SaveChat { saving = false } }
    }
}

struct AccountSettings: View {
    var body: some View {
        let repo = Beetle.repo
        if let a = repo.me?.account {
            HStack(spacing: 14) {
                Avatar(a.who, size: 56)
                VStack(alignment: .leading, spacing: 2) {
                    Text(a.who.label).type(Txt.heading)
                    Text(a.who.id).type(Txt.small).textSelection(.enabled)
                }
            }
            .padding(.top, 24).padding(.bottom, 16)
            AccessRow()
            if let u = repo.me?.host.accountsUrl.flatMap(URL.init(string:)) {
                Card { ListRow("Silicon Accounts", detail: "Your name, photo and sign-in are kept there", icon: Ph.identificationCard, divider: false, action: { NSWorkspace.shared.open(u) }, trailing: { PhIcon(Ph.arrowSquareOut, size: 15, tint: Ui.faint) }).setting("accounts") }.padding(.top, 10)
            }
            SectionLabel("This Beetle")
            Card { ListRow(URL(string: Config.baseURL)?.host ?? Config.baseURL, detail: repo.me?.member == true ? "You are a member: you can make silicons here" : "You are a guest here", icon: Ph.bug, divider: false) }
            Card { ListRow("Sign out", detail: "Unsent drafts on this Mac are removed. What silicons were let into here is turned off.", icon: Ph.signOut, danger: true, divider: false, action: { SignOut.ask() }).setting("out") }.padding(.top, 22)
        } else {
            Text("Not signed in").type(Txt.small).padding(.top, 24)
        }
    }
}

struct HelpSettings: View {
    private static let keys: [(String, String)] = [
        ("Find a setting, here", "⌘F or /"), ("Settings", "⌘,"), ("Find in a chat", "⌘F"), ("Find in all chats", "⇧⌘F"), ("New chat", "⌘N"), ("New group", "⇧⌘N"), ("New silicon", "⌥⌘N"),
        ("The first nine chats", "⌘1 to ⌘9"), ("Next and previous chat", "⌥⌘↓ ⌥⌘↑"), ("Write a message", "⌘L"), ("Attach a file", "⇧⌘A"), ("Change your last one", "↑ in an empty message"), ("Stop a reply", "⌘."),
        ("Call, and with video", "⌃⌘C ⌃⌘V"), ("Chat details", "⌘I"), ("Hide the chats", "⌃⌘S"), ("Back and forward", "⌘[ ⌘]"), ("Home", "⇧⌘H"), ("Terminals", "⌃⌘T"), ("Stop everything silicons run here", "⌥⌘."),
    ]
    var body: some View {
        let base = Config.baseURL
        Card {
            link("Everything Beetle can do", "With what to say to your silicon for each", Ph.sparkle, base + "/all-features").setting("features")
            link("How Beetle works", "For the curious, and for those who build on it", Ph.bookOpen, base + "/docs/", last: true).setting("docs")
        }
        .padding(.top, 22)
        SectionLabel("Keyboard shortcuts").setting("shortcuts")
        Card {
            ForEach(Array(Self.keys.enumerated()), id: \.offset) { i, k in
                ListRow(k.0, divider: i < Self.keys.count - 1) { } trailing: { Text(k.1).type(Txt.small.color(Ui.ink)).padding(.horizontal, 8).padding(.vertical, 3).background(Ui.muted, in: Squircle(7)) }
            }
        }
    }
    private func link(_ title: String, _ detail: String, _ icon: String, _ to: String, last: Bool = false) -> some View {
        ListRow(title, detail: detail, icon: icon, divider: !last, action: { if let u = URL(string: to) { NSWorkspace.shared.open(u) } }, trailing: { PhIcon(Ph.arrowSquareOut, size: 15, tint: Ui.faint) })
    }
}
