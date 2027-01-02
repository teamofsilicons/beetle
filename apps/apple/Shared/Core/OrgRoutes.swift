import Foundation

// Which pages an organization has in Settings, for whom, and where each is.

/// A section of an organization in Settings, by its word in the address (`#/org/<section>` and `beetle://org/<section>`).
enum OrgSection: String, CaseIterable, Identifiable, Hashable, Sendable {
    case overview, profile, members, teams, invites, silicons, home, guests, activity, security, owners, leave
    var id: String { rawValue }

    var label: String {
        switch self {
        case .invites: return "Invitations and links"
        case .home: return "Home and usage"
        case .owners: return "Ownership"
        default: return rawValue.capitalized
        }
    }
    var icon: String {
        switch self {
        case .overview: return Ph.buildings
        case .profile: return Ph.identificationCard
        case .members: return Ph.users
        case .teams: return Ph.usersThree
        case .invites: return Ph.envelopeSimple
        case .silicons: return Ph.sparkle
        case .home: return Ph.houseSimple
        case .guests: return Ph.userPlus
        case .activity: return Ph.chartBar
        case .security: return Ph.shieldCheck
        case .owners: return Ph.crownSimple
        case .leave: return Ph.signOut
        }
    }
    /// What it is also looked for with.
    var words: String {
        switch self {
        case .overview: return "organization dashboard"
        case .profile: return "name photo picture logo id"
        case .members: return "people person role admin owner handle remove"
        case .teams: return "group groups department"
        case .invites: return "invite add people join link qr code email"
        case .silicons: return "agents ais who can use make ask bring"
        case .home: return "rights who can see limits model accounts make silicons"
        case .guests: return "outside visitor outsiders"
        case .activity: return "usage log history who when messages calls download csv"
        case .security: return "sign out signed in devices sessions"
        case .owners: return "owner vote step down hand over"
        case .leave: return "quit go exit"
        }
    }

    /// Whether this person has it, by what they may do. `offered`: ownership was offered to them.
    func there(_ me: Me?, offered: Bool) -> Bool {
        guard let me, me.org != nil else { return false }
        switch self {
        case .overview, .profile, .members, .teams, .silicons, .leave: return true
        case .invites: return me.can.invite
        case .home, .guests: return me.can.settings
        case .activity: return me.can.activity != .own
        case .security: return me.can.security
        case .owners: return me.can.owners || offered
        }
    }
}

/// A page of it: a section, or one person or team in it.
struct OrgRoute: Hashable, Sendable {
    var section: OrgSection
    var at: String?
    init(_ section: OrgSection, _ at: String? = nil) { self.section = section; self.at = at }
    /// From an address: what comes after "org". Words nobody knows lead to the overview.
    init(path: [String]) {
        let s = path.first.flatMap(OrgSection.init) ?? .overview
        self.init(s, [.members, .teams, .activity].contains(s) ? path.dropFirst().first?.nilIfBlank : nil)
    }
}
