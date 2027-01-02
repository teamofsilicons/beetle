import Foundation

// What this Mac's Settings have, and for whom.

extension MacSection {
    /// A guest has no Home; an older Beetle doesn't reach computers.
    @MainActor var here: Bool {
        switch self {
        case .home: return Beetle.repo.me?.member != false
        case .computer: return Beetle.mac.available
        case .org: return Beetle.repo.me?.org != nil
        case .privacy: return Beetle.repo.me?.org != nil || CountedPart.has
        default: return true
        }
    }
}

extension SettingsSpot {
    /// What were pages of the window before, and are here now.
    init?(screen s: Screen) {
        switch s {
        case .home: self.init(.home)
        case .usage: self.init(.home, .usage)
        case .computer: self.init(.computer)
        case .terminals: self.init(.computer, .terminals)
        case .silicon(let h, let part): self.init(.silicons, .silicon(h, part))
        case .chat, .newSilicon: return nil
        }
    }
}

extension SettingsPlace {
    /// Where one is, or the start when this Mac or this person has no such section.
    var at: SettingsSpot { spot.section.here ? spot : SettingsSpot(.general) }
}

extension ChatSize {
    /// From here on, in every chat that is open too.
    @MainActor static func use(_ s: ChatSize) {
        guard s != now else { return }
        keep(s)
        ChatBox.resize()
        Said.forget()
        ChatDeck.again()
    }
}

extension SettingsFind {
    /// All there is in Settings now, with what is there only for some: their silicons, their chats, their accounts.
    @MainActor static func all() -> [SettingThing] {
        let repo = Beetle.repo
        func t(_ s: MacSection, _ at: String?, _ title: String, _ about: String = "", _ words: String = "", _ inside: SettingsSpot.Inside? = nil) -> SettingThing {
            SettingThing(title: title, about: about, words: words, spot: SettingsSpot(s, inside), at: at)
        }
        let about: [MacSection: String] = [.general: "look writing keyboard", .notifications: "alerts sounds mute quiet", .calls: "ring video camera recording", .storage: "space files export save",
            .home: "ai accounts usage limits claude chatgpt models", .silicons: "agents ais", .widgets: "desktop home screen", .computer: "permissions rules terminals commands screen files control mac",
            .account: "profile sign out name photo", .devices: "phone tablet computer", .updates: "version download install mac windows iphone android", .help: "guide docs support"]
        var all = MacSection.allCases.filter { $0 != .org }.map { t($0, nil, $0.label, "", about[$0] ?? "") }
        all += [
            t(.general, "look", "Appearance", "Light, dark, or as this Mac", "theme dark light mode night"),
            t(.general, "text", "Text size", "Of the words in your chats", "font bigger smaller zoom letters"),
            t(.general, "enter", "Return sends", "", "enter key send new line compose"),
            t(.general, "login", "Open at login", "", "start launch startup"),
            t(.general, "ask", "Ask from anywhere", "A shortcut that opens Beetle", "hotkey global shortcut keys quick"),
            t(.help, "shortcuts", "Keyboard shortcuts", "", "hotkeys keys"),
            t(.notifications, "notify", "Notify me", "", "alerts banners messages"),
            t(.notifications, "words", "Show what they say", "", "preview message text privacy"),
            t(.notifications, "sound", "Sounds", "", "noise ping mute silent"),
            t(.notifications, "still", "Quiet hours", "", "do not disturb night sleep schedule silence"),
            t(.calls, "rings", "Ring on this Mac", "", "ringtone sound incoming call"),
            t(.calls, "recording", "Calls are recorded and transcribed", "", "consent transcript record notice"),
            t(.calls, "camera", "Camera and microphone", "", "permission video webcam sound"),
            t(.storage, "kept", "Chats and media on this Mac", "", "space cache disk free up clear pictures"),
            t(.storage, "save", "Save a chat as a file", "Every message in it, to read or to keep", "export download backup transcript history text json"),
            t(.silicons, "new", "New silicon", "", "create make add"),
            t(.account, "accounts", "Silicon Accounts", "", "password email profile name photo"),
            t(.account, "out", "Sign out", "", "log out leave"),
            t(.help, "features", "Everything Beetle can do", "", "features guide how to"),
            t(.help, "docs", "How Beetle works", "", "docs documentation manual"),
        ]
        if let t = Counted.shared.state?.rows {
            all += [t_(t.s("title"), "analytics tracking usage data share opt out statistics"), t_(t["copy"].s("title"), "my data export what beetle counted"), t_(t["remove"].s("title"), "erase my data analytics")]
            func t_(_ title: String, _ words: String) -> SettingThing { SettingThing(title: title, about: "", words: words, spot: SettingsSpot(.privacy), at: nil) }
        }
        if Loudness.has { all.append(t(.notifications, "account", "Mute \(repo.me?.org?.name ?? "this account")", "And its quiet hours, on all your devices", "silence do not disturb dnd snooze off night sleep schedule weekend account")) }
        if Beetle.mac.phoneWaits != nil { all.append(t(.notifications, "phone", "Keep my phone quiet while I’m at a computer", "", "quiet phone notify mobile")) }
        all += OrgSection.mine.map { s in SettingThing(title: s.label, about: "", words: s.words, spot: SettingsSpot(OrgRoute(s)), at: nil) }
        if MacSection.home.here {
            all += [t(.home, nil, "AI accounts", "What your silicons think with", "claude chatgpt openai anthropic connect sign in subscription api key"),
                    t(.home, nil, "Usage", "What is left of each account, and when it starts over", "limits quota tokens requests left reset", .usage),
                    t(.home, nil, "Which model does what", "For each kind of work, the models your Home tries", "routing board advanced opus gpt lanes", .models)]
            all += (repo.home?.accounts ?? []).map { t(.home, nil, $0.name, "", "account limits usage") }
        }
        if MacSection.computer.here {
            all += [t(.computer, "off", "Turn everything off", "Every silicon, every part of this Mac", "stop disable kill switch"),
                    t(.computer, "table", "Who may do what", "Each silicon and each part of this Mac", "permissions allow deny terminal files screen control clipboard apps automation"),
                    t(.computer, "always", "Folders, secrets and answering from my phone", "", "rules variables environment tokens keys fence"),
                    t(.computer, "happened", "What happened here", "Every command and terminal", "log activity history"),
                    t(.computer, nil, "Terminals", "Live, and stopped from here", "commands shell running stop", .terminals)]
        }
        for s in repo.silicons where s.role != "guest" && s.stage == "deployed" {
            for p in [SiliconPart.general, .who, .models, .apps, .dna, .logs] where p != .who || s.org != nil && s.can.who { all.append(t(.silicons, nil, "\(s.name): \(p.title)", "", "\(words[p] ?? "") \(s.handle)", .silicon(s.handle, p))) }
        }
        all += repo.items.filter { !$0.unfinished }.map { t(.notifications, "chat-\($0.key)", $0.name, "Whether it notifies you", "mute") }
        return all.filter { $0.spot.section.here }
    }

    private static let words: [SiliconPart: String] = [.general: "name photo about pause restart remove", .models: "minds opus gpt thinks", .apps: "email calendar tools connect", .dna: "prompts genes memory", .logs: "errors output"]
}
