import SwiftUI

/// What each page is called when it is counted (Counted.swift). A page without a name of its own counts as the nearest that has one.
extension Counted {
    static func show() {
        let nav = Beetle.nav
        if SettingsPlace.shared.open { return screen(name(SettingsPlace.shared.at)) }
        if let p = Begin.shared.path.last { return screen(name(p)) }
        switch nav.over {
        case .newChat, .quick: return screen("new_chat")
        case .newGroup: return screen("new_group")
        case .requests: return screen("requests")
        case .hidden: return screen("chats")
        case .join: return screen("join")
        case .ask: return screen("silicon_request")
        default: break
        }
        switch nav.beside {
        case .info?: return screen("chat_info")
        case .pins?: return screen("pinned")
        case .files?: return screen("shared")
        case .search?: return screen("search")
        case nil: break
        }
        switch nav.page {
        case .chat(let key)?: screen(chat: key)
        case .newSilicon?: screen("new_silicon")
        default: screen("chats")
        }
    }
    static func name(_ at: SettingsSpot) -> String {
        switch at.inside {
        case .models?: return "home_models"
        case .usage?: return "home_usage"
        case .terminals?: return "settings_terminals"
        case .device?: return "device"
        case .silicon(_, let p)?:
            switch p {
            case .models: return "silicon_models"
            case .apps: return "silicon_apps"
            case .dna: return "silicon_dna"
            case .logs: return "silicon_logs"
            case .who: return "silicon_people"
            default: return "silicon_general"
            }
        case .org(let r)?: return name(r)
        case nil: break
        }
        switch at.section {
        case .general: return "settings_general"
        case .notifications: return "settings_notifications"
        case .calls: return "settings_calls"
        case .storage: return "settings_storage"
        case .home: return "home"
        case .silicons: return "settings_silicons"
        case .widgets: return "settings_widgets"
        case .computer: return "settings_device"
        case .account: return "settings_account"
        case .privacy: return "settings_privacy"
        case .devices: return "settings_devices"
        case .updates: return "settings_updates"
        case .help: return "settings_help"
        case .org: return "organization"
        }
    }
}
