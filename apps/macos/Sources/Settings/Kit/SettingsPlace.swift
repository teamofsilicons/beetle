import SwiftUI
import Observation

/// The parts of Settings, in the order and words every Beetle has them (web/hub-sections.js).
enum MacSection: String, CaseIterable, Identifiable, Hashable {
    case general, notifications, calls, storage, org, home, silicons, widgets, computer, account, privacy, devices, updates, help
    var id: String { rawValue }

    enum Group: String, CaseIterable { case first = "", org = "Organization", silicons = "Silicons", mac = "This Mac", account = "Account" }

    var group: Group {
        switch self {
        case .general, .notifications, .calls, .storage: return .first
        case .home, .silicons, .widgets: return .silicons
        case .computer: return .mac
        case .account, .privacy, .devices, .updates, .help: return .account
        case .org: return .org
        }
    }

    var label: String {
        switch self {
        case .silicons: return "Your silicons"
        case .computer: return "Computer use"
        case .updates: return "Updates and apps"
        case .org: return "Organization"
        default: return rawValue.capitalized
        }
    }

    var icon: String {
        switch self {
        case .general: return Ph.slidersHorizontal
        case .notifications: return Ph.bell
        case .calls: return Ph.phone
        case .storage: return Ph.hardDrives
        case .home: return Ph.houseSimple
        case .silicons: return Ph.sparkle
        case .widgets: return Ph.squaresFour
        case .computer: return Ph.laptop
        case .account: return Ph.userCircle
        case .privacy: return Ph.lockSimple
        case .devices: return Ph.devices
        case .org: return Ph.buildings
        case .updates: return Ph.arrowCircleDown
        case .help: return Ph.question
        }
    }
}

enum SiliconPart: String, Hashable, CaseIterable, Identifiable {
    case general, who, dna, models, apps, computer, interface, logs, info
    var id: String { rawValue }
}

/// A place in Settings: a section, or a page inside one.
struct SettingsSpot: Hashable {
    enum Inside: Hashable { case models, usage, terminals, device(String), silicon(String, SiliconPart), org(OrgRoute) }

    var section: MacSection
    var inside: Inside?
    /// A page of the organization.
    init(_ org: OrgRoute) { section = .org; inside = .org(org) }
    var org: OrgRoute? { if case .org(let r)? = inside { return r }; return section == .org ? OrgRoute(.overview) : nil }
    init(_ section: MacSection, _ inside: Inside? = nil) { self.section = section; self.inside = section == .org ? inside ?? .org(OrgRoute(.overview)) : inside }

    /// Where an address leads: `beetle://settings/computer/terminals` and, on the web, `#/settings/computer`. A word nobody
    /// knows (a newer Beetle's) leads to Settings all the same.
    init?(path: [String]) {
        guard let first = path.first, let s = MacSection(rawValue: first) else { return nil }
        if s == .org { self.init(OrgRoute(path: Array(path.dropFirst()))); return }
        self.init(s)
        guard path.count > 1 else { return }
        switch (s, path[1]) {
        case (.home, "models"): inside = .models
        case (.home, "usage"): inside = .usage
        case (.computer, "terminals"): inside = .terminals
        case (.devices, let id): inside = .device(id)
        case (.silicons, let h) where h != "default-dna": inside = .silicon(h, path.count > 2 ? SiliconPart(rawValue: path[2]) ?? .general : .general)
        default: break
        }
    }
}

/// Settings, which lie over the window: whether they are open and where in them one is.
@MainActor
@Observable
final class SettingsPlace {
    static let shared = SettingsPlace()

    private(set) var open = false
    private(set) var spot = SettingsSpot(.general)
    /// The setting a search or a link leads to: brought into sight and lit for a moment.
    private(set) var pointed: String?
    /// Asks for the search field (⌘F, /).
    private(set) var finding = 0
    /// What is being looked for.
    var words = ""
    private var before: [SettingsSpot] = []

    func show(_ to: SettingsSpot? = nil, at setting: String? = nil) {
        let next = to ?? spot
        if open, next != spot { before.append(spot); if before.count > 40 { before.removeFirst() } }
        pointed = setting
        words = ""
        if spot != next { spot = next }
        if !open { open = true }
    }

    /// Another part of the page that is open: the way back does not go through each.
    func swap(_ to: SettingsSpot) { pointed = nil; spot = to }

    /// Where one was before here; out of Settings at their start.
    func back() { if let last = before.popLast() { pointed = nil; spot = last } else { close() } }

    /// Back from a page that is no more, to the one it was in.
    func back(to s: SettingsSpot) { while let last = before.popLast() { if last == s { break } }; pointed = nil; spot = s }

    func close() {
        guard open else { return }
        open = false
        pointed = nil
        words = ""
        before = []
    }

    func find() { finding += 1 }
    func seen(_ setting: String) { if pointed == setting { pointed = nil } }

    /// A silicon that is no more, or no longer theirs.
    func gone(_ handle: String) {
        func of(_ s: SettingsSpot) -> Bool { if case .silicon(handle, _)? = s.inside { return true }; return false }
        before.removeAll(where: of)
        if of(spot) { spot = SettingsSpot(.silicons) }
    }

    /// Open, and at this place.
    func shows(_ s: SettingsSpot) -> Bool { open && spot == s }
}

/// Where Settings lie in a window this big: nearly all of it, clear of its own buttons at the top.
enum SettingsRoom {
    static func of(_ s: CGSize) -> CGRect {
        let side = max(14, min(44, (s.width - 900) / 2)), top: CGFloat = 46, bottom = max(14, min(36, (s.height - 620) / 2))
        let wide = min(1180, s.width - 2 * side), tall = min(900, s.height - top - bottom)
        return CGRect(x: ((s.width - wide) / 2).rounded(), y: (top + max(0, (s.height - top - bottom - tall) / 2)).rounded(), width: wide.rounded(), height: max(0, tall.rounded()))
    }
}
