import SwiftUI

// What Settings is made of: the same sections, in the same order and words, as on the web and on a computer, each
// with a page of its own, and every setting in them by the words somebody would look for it with.

enum SettingsPart: String, CaseIterable, Identifiable, Hashable {
    case general, notifications, calls, storage, home, silicons, widgets, computer, account, privacy, devices, updates, help
    var id: String { rawValue }

    var label: String {
        switch self {
        case .general: "General"
        case .notifications: "Notifications"
        case .calls: "Calls"
        case .storage: "Storage"
        case .home: "Home"
        case .silicons: "Your silicons"
        case .widgets: "Widgets"
        case .computer: "What silicons may do"
        case .account: "Account"
        case .privacy: "Privacy"
        case .devices: "Devices"
        case .updates: "Updates and apps"
        case .help: "Help"
        }
    }

    var icon: String {
        switch self {
        case .general: Ph.gearSix
        case .notifications: Ph.bell
        case .calls: Ph.phone
        case .storage: Ph.hardDrive
        case .home: Ph.houseSimple
        case .silicons: Ph.robot
        case .widgets: Ph.squaresFour
        case .computer: Device.isPad ? Ph.deviceTablet : Ph.deviceMobile
        case .account: Ph.userCircle
        case .privacy: Ph.lockSimple
        case .devices: Ph.devices
        case .updates: Ph.downloadSimple
        case .help: Ph.question
        }
    }

    /// The page it is. What silicons may do here had one before Settings did, and other places open it.
    var screen: Screen { self == .computer ? .phoneTools : .settingsPart(self) }

    /// How the list is grouped, each group under its heading.
    @MainActor static var groups: [(String?, [SettingsPart])] {
        [(nil, [.general, .notifications, .calls, .storage]), ("Silicons", [.home, .silicons, .widgets]), ("This \(Device.kind)", [.computer]), ("Account", [.account] + (Beetle.repo.me?.org != nil || CountedPart.has ? [.privacy] : []) + [.devices, .updates, .help])]
    }

    /// From a link: `beetle://settings/<id>`, and `?tab=` as it was before.
    static func named(_ id: String?) -> SettingsPart? { id.flatMap { SettingsPart(rawValue: $0.lowercased()) } }
}

extension Screen {
    /// The section of Settings this page is, if it is one.
    var part: SettingsPart? {
        switch self {
        case .settingsPart(let p): p
        case .phoneTools: .computer
        default: nil
        }
    }
    /// A page of Settings: beside the chats (an iPad) the sections take the chats' place.
    var ofSettings: Bool { if case .org = self { return true }; return self == .settings || part != nil }
}

/// One thing that can be set, as the search finds it.
struct SettingsFind: Identifiable, Hashable {
    var title: String
    var part: SettingsPart
    /// Words it is also looked for with.
    var words = ""
    /// Its own page, where it has one.
    var screen: Screen?
    /// A page of the organization, which is no part of these.
    var org: OrgSection?
    var id: String { "\(org?.rawValue ?? part.rawValue) \(title)" }

    /// Every word of what was typed is in its title, its section or its other words.
    func fits(_ q: [Substring]) -> Bool {
        let all = "\(title) \(part.label) \(words)".lowercased()
        return q.allSatisfy { all.contains($0) }
    }

    /// Everything there is to set, in the order of the sections. Each silicon and each account is found by its name.
    @MainActor static func all() -> [SettingsFind] {
        let repo = Beetle.repo, it = Device.noun
        var out: [SettingsFind] = [
            .init(title: "Who answers when you ask", part: .general, words: "ask siri action button control centre shortcut default silicon voice"),
            .init(title: "Where to ask from", part: .general, words: "ask siri action button control centre lock screen shortcut"),
            .init(title: "Hidden chats", part: .general, words: "restore bring back archive"),
            .init(title: "Notifications", part: .notifications, words: "messages alerts sounds previews badge"),
            .init(title: "Quiet while I’m at a computer", part: .notifications, words: "mute silent do not disturb focus"),
            .init(title: "Muted chats", part: .notifications, words: "unmute silent"),
            .init(title: "Calls ring in Beetle", part: .calls, words: "ring answer incoming silicon ring"),
            .init(title: "Microphone", part: .calls, words: "permission voice sound"),
            .init(title: "Camera", part: .calls, words: "permission video"),
            .init(title: "What is kept on this \(it)", part: .storage, words: "space clear cache chats photos media size delete"),
            .init(title: "Keep media for", part: .storage, words: "days photos videos download"),
        ]
        if repo.me?.can.home == true {
            out += [
                .init(title: "AI accounts", part: .home, words: "add connect provider claude chatgpt codex gemini google openai anthropic opencode pi subscription"),
                .init(title: "What is left of each account", part: .home, words: "usage limits weekly hour resets starts over percent"),
                .init(title: "Sign in again", part: .home, words: "log in signed out expired account"),
                .init(title: "API keys", part: .home, words: "openrouter groq token key"),
                .init(title: "Check or try an account", part: .home, words: "test works ping chat"),
                .init(title: "Rename or remove an account", part: .home, words: "delete name"),
                .init(title: "Which model does what", part: .home, words: "models order opus sonnet gpt routing board lists thinking speed fast", screen: .homeModels),
                .init(title: "Activity", part: .home, words: "last 24 hours requests tokens failed"),
                .init(title: "New silicon", part: .silicons, words: "create make add", screen: .newSilicon(resume: nil)),
                .init(title: "Bring one you already have", part: .silicons, words: "adopt reuse existing silicon key"),
            ]
            for s in repo.silicons where s.role != "guest" && s.stage == "deployed" {
                out.append(.init(title: s.name, part: .silicons, words: "\(s.id) name photo models apps prompts dna logs pause restart share remove", screen: .info("s:\(s.handle)")))
            }
            for a in repo.home?.accounts ?? [] { out.append(.init(title: a.name, part: .home, words: "account \(a.plan ?? "")")) }
        }
        out += [
            .init(title: "Widgets", part: .widgets, words: "home screen lock screen standby add"),
            .init(title: "Live Activity", part: .widgets, words: "dynamic island while a silicon works lock screen"),
            .init(title: "Silicons may use this \(it)", part: .computer, words: "phone tools permissions off on"),
            .init(title: "What Beetle may do", part: .computer, words: "permissions location wi-fi bluetooth alarms timers notifications allow"),
            .init(title: "What each silicon may use", part: .computer, words: "phone tools calendar contacts photos health music reminders motion location always allow ask deny"),
            .init(title: "Places", part: .computer, words: "home office geofence location save"),
            .init(title: "Rules", part: .computer, words: "reminders when i arrive triggers automation"),
            .init(title: "Your name and photo", part: .account, words: "profile picture silicon accounts id"),
            .init(title: "Sign out", part: .account, words: "log out leave"),
            .init(title: "What your sign-in may use", part: .account, words: "apps sign in again add briefcase access"),
            .init(title: "Your devices", part: .devices, words: "phone computer mac pc ipad"),
            .init(title: "What silicons do on your computers", part: .devices, words: "terminal command running stop allow", screen: .computers),
            .init(title: "Everything silicons asked for", part: .devices, words: "log history commands computer", screen: .computerLog),
            .init(title: "Version", part: .updates, words: "update new about build"),
            .init(title: "Beetle for other devices", part: .updates, words: "download mac windows android iphone ipad app get"),
            .init(title: "Everything Beetle can do", part: .help, words: "features how to guide new"),
        ]
        if let name = repo.me?.org?.name { out += OrgSection.mine.map { .init(title: $0.label, part: .general, words: "\($0.words) \(name)", screen: .org(OrgRoute($0)), org: $0) } }
        return out
    }

    @MainActor static func find(_ text: String) -> [SettingsFind] {
        let q = text.lowercased().split(whereSeparator: \.isWhitespace)
        guard !q.isEmpty else { return [] }
        let hits = all().filter { $0.fits(q) }
        // What begins with it first, then what has it as it was written, then the rest as the sections have them.
        let first = q[0], said = [q.joined(separator: " ")[...]]
        func rank(_ f: SettingsFind) -> Int { f.title.lowercased().hasPrefix(first) ? 0 : f.fits(said) ? 1 : 2 }
        return (0...2).flatMap { r in hits.filter { rank($0) == r } }
    }
}
