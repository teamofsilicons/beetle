import SwiftUI

/// What each page is called when it is counted (Counted.swift). A page without a name of its own counts as the nearest that has one.
extension Counted {
    static func show(_ s: Screen?) {
        guard let s else { return screen("chats") }
        switch s {
        case .chat(let key): screen(chat: key)
        case .newChat: screen("new_chat")
        case .newGroup: screen("new_group")
        case .newSilicon: screen("new_silicon")
        case .siliconAsk: screen("silicon_request")
        case .settings: screen("settings")
        case .settingsPart(let p): screen(name(p))
        case .homeModels, .homeLane: screen("home_models")
        case .phoneTools: screen("settings_device")
        case .computers, .device: screen("device")
        case .terminal: screen("terminal")
        case .computerLog: screen("settings_terminals")
        case .info(let key): screen(key.hasPrefix("s:") ? "silicon_general" : Beetle.repo.item(key)?.isGroup == true ? "group_info" : "contact")
        case .shared, .links: screen("shared")
        case .pins: screen("pinned")
        case .search: screen("search")
        case .logs: screen("silicon_logs")
        case .siliconModels: screen("silicon_models")
        case .siliconApps: screen("silicon_apps")
        case .siliconDetails: screen("silicon_info")
        case .siliconMinds: screen("silicon_dna")
        case .siliconWho: screen("silicon_people")
        case .org(let r): screen(name(r))
        case .shareTo: screen("new_chat")
        }
    }
    static func name(_ p: SettingsPart) -> String {
        switch p {
        case .general: "settings_general"
        case .notifications: "settings_notifications"
        case .calls: "settings_calls"
        case .storage: "settings_storage"
        case .home: "home"
        case .silicons: "settings_silicons"
        case .widgets: "settings_widgets"
        case .computer: "settings_device"
        case .account: "settings_account"
        case .privacy: "settings_privacy"
        case .devices: "settings_devices"
        case .updates: "settings_updates"
        case .help: "settings_help"
        }
    }
}
