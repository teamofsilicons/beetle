import Foundation

// What Beetle says of organizations and of the accounts on this device (docs/organizations.md, section 9).

/// Where an account is: on its own, or in an organization.
struct Space: Hashable, Sendable {
    var organization = false
    var name = "Individual"
    var orgId: String?
    var logo: String?

    init() {}
    /// As far as an account's id tells: "c:alex.acme" is in an organization.
    init(of accountId: String) {
        guard let org = accountId.split(separator: ".", maxSplits: 1).dropFirst().first.map(String.init) else { return }
        organization = true; name = org; orgId = org
    }
    init(_ j: JSON) {
        organization = j.s("kind") == "organization"
        name = j.so("name")?.nilIfBlank ?? (organization ? j.s("org_id") : "Individual")
        orgId = j.so("org_id"); logo = j.so("logo_url")?.nilIfBlank
    }
    var json: JSON { .of(["kind": organization ? "organization" : "individual", "name": name, "org_id": orgId, "logo_url": logo]) }
}

enum OrgRole: String, Sendable {
    case owner, admin, member
    var word: String { rawValue.prefix(1).uppercased() + rawValue.dropFirst() }
}

/// The organization of the account in use, as `/api/me` says it.
struct MyOrg: Hashable, Sendable {
    struct Team: Hashable, Sendable, Identifiable { var id: String; var name: String; var admin: Bool }
    enum State: String, Sendable {
        case ok
        /// Silicon Organizations isn't answering: what is shown is from its last answer, and changes wait.
        case old
        /// This sign-in can't change anything there until Silicon Accounts has asked once more.
        case signIn = "sign_in"
        /// The organization doesn't allow an app Beetle needs.
        case blocked
    }
    var id: String
    var name: String
    var logo: String?
    var role: OrgRole
    var manageAdmins: Bool
    var teams: [Team]
    var state: State

    init(_ j: JSON) {
        id = j.s("org_id"); name = j.so("name")?.nilIfBlank ?? id; logo = j.so("logo_url")?.nilIfBlank
        role = OrgRole(rawValue: j.s("role")) ?? .member
        manageAdmins = j.b("manage_admins")
        teams = j.list("teams") { Team(id: $0.s("id"), name: $0.s("name"), admin: $0.b("admin")) }
        state = State(rawValue: j.s("state")) ?? .ok
    }
}

/// What the account in use may do. Pages are shown and hidden by this, never by a role.
struct Can: Hashable, Sendable {
    enum Activity: String, Sendable { case all, teams, own }
    var home = false, usage = false, configure = false
    var make = false, ask = false
    var invite = false
    /// Sees everybody in the organization, or only some.
    var allMembers = false
    var teams = false
    /// The teams they look after.
    var teamAdmin: [String] = []
    var settings = false, security = false, owners = false, bring = false
    var activity: Activity = .own

    init() {}
    /// A Beetle from before organizations says only whether the account has pages for a Home and for making silicons.
    init(_ me: JSON) {
        guard let c = me["can"].object.map(JSON.object) else { home = me.b("member"); usage = home; configure = home; make = home; return }
        home = c.b("home"); usage = c.b("usage"); configure = c.b("configure"); make = c.b("make"); ask = c.b("ask"); invite = c.b("invite")
        allMembers = c.s("members") == "all"; teams = c.b("teams"); teamAdmin = c.strings("team_admin")
        settings = c.b("settings"); security = c.b("security"); owners = c.b("owners"); bring = c.b("bring")
        activity = Activity(rawValue: c.s("activity")) ?? .own
    }
}

/// An account of this device, as it is shown wherever one is chosen.
struct AccountHere: Identifiable, Hashable, Sendable {
    enum State: String, Sendable { case ok, ended, blocked }
    var owner: Owner
    var who: Who
    var space = Space()
    var role: OrgRole?
    /// Signed out from somewhere else (it can be signed in to again from here), or an app is blocked.
    var state: State = .ok
    var why: String?
    var chats = 0, calls = 0
    var muted = false
    var mutedUntil: String?
    var quiet = false
    /// Not for an individual account that only ever led to an organization: it is signed in, and isn't shown.
    var chosen = true

    var id: Owner { owner }

    init(owner: Owner, who: Who? = nil, space: Space? = nil) { self.owner = owner; self.who = who ?? Who(id: owner.accountId); self.space = space ?? Space(of: owner.accountId) }

    /// One of `/api/device/accounts`, and as it is kept here.
    init(_ j: JSON, base: String) {
        let a = j["account"]
        owner = Owner(base: base, accountId: a.s("id"))
        who = Who(id: a.s("id"), name: a.s("display_name"), pfp: a.so("pfp_url"), kind: a.so("kind"), uuid: a.so("uuid"))
        space = Space(j["space"])
        role = OrgRole(rawValue: j.s("role"))
        state = State(rawValue: j.s("state")) ?? .ok
        why = j.so("why")
        chats = j["unread"].i("chats"); calls = j["unread"].i("calls")
        chosen = j["chosen"].boolOrNil ?? true
        muted = j["notify"].b("muted"); mutedUntil = j["notify"].so("muted_until"); quiet = j["notify"].b("quiet_now")
    }

    var json: JSON {
        .of(["account": JSON.of(["id": who.id.isEmpty ? owner.accountId : who.id, "display_name": who.name, "pfp_url": who.pfp, "kind": who.kind, "uuid": who.uuid]), "space": space.json, "role": role?.rawValue, "chosen": chosen,
             "state": state.rawValue, "why": why, "unread": JSON.of(["chats": chats, "calls": calls]), "notify": JSON.of(["muted": muted, "muted_until": mutedUntil, "quiet_now": quiet])])
    }

    /// What tells it from the others: the organization, or that it is nobody's.
    var place: String { space.name }
    /// "Acme · Owner", "Individual".
    var detail: String { [space.name, space.organization ? role?.word : nil].compactMap { $0 }.joined(separator: " · ") }
    var unread: Int { chats + calls }
}

/// An organization one is in and that isn't signed in to here, or is invited to.
struct OrgNear: Hashable, Sendable, Identifiable {
    var id: String
    var name: String
    var logo: String?
    var role: OrgRole?
    /// The account one has in it.
    var account: String?

    init(_ j: JSON) {
        id = j.s("org_id"); name = j.so("name")?.nilIfBlank ?? id; logo = j.so("logo_url")?.nilIfBlank
        role = OrgRole(rawValue: j.s("role")); account = j["work_account"].so("id")
    }
}

struct OrgInvite: Hashable, Sendable, Identifiable {
    var id: String
    var orgId: String
    var name: String
    var logo: String?
    var handle: String
    var teams: [String]
    var by: String?
    var ends: String?

    init(_ j: JSON) {
        id = j.s("id"); orgId = j.s("org_id"); name = j.so("org_name")?.nilIfBlank ?? orgId; logo = j.so("logo_url")?.nilIfBlank
        handle = j.s("handle"); by = j["by"].so("name")?.nilIfBlank; ends = j.so("ends_at")
        teams = j["teams"].array.compactMap { $0.string ?? $0.so("name") }
    }
}

/// `GET /api/device/accounts`: who is signed in here, and what else this person could be.
struct DeviceAccounts: Sendable {
    var most: Int
    var accounts: [AccountHere]
    var orgs: [OrgNear]
    var invites: [OrgInvite]
    /// Silicon Organizations didn't say which there are.
    var away: Bool
    /// They have an individual account here, but only ever used an organization: no row, but "Make an individual account".
    var unchosen: String?

    init(_ j: JSON, base: String) {
        most = j.io("max") ?? 10
        accounts = j.list("accounts") { AccountHere($0, base: base) }.filter { !$0.owner.accountId.isEmpty }
        orgs = j.list("orgs", OrgNear.init); invites = j.list("invites", OrgInvite.init); away = j.b("away")
        unchosen = j["individual"].isObject && !j["individual"].b("chosen") ? j["individual"].so("id") : nil
    }
}

/// When an account keeps quiet: for a while, or every day between two times. It follows the account to every device.
struct NotifyRules: Hashable, Sendable {
    struct Mute: Hashable, Sendable {
        var until: String?
        var calls = true
        func holds(_ now: Date = Date()) -> Bool { until.flatMap(When.parse).map { $0 > now } ?? true }
    }
    struct Quiet: Hashable, Sendable {
        /// 1 is Monday, 7 is Sunday.
        var days: [Int] = Array(1...7)
        var from = "22:00", to = "07:00", tz: String?
        var calls = false
    }
    var mute: Mute?
    var quiet: Quiet?

    init() {}
    init(_ j: JSON) {
        mute = j.opt("mute") { Mute(until: $0.so("until"), calls: $0["calls"].boolOrNil ?? true) }
        quiet = j.opt("quiet") { q in Quiet(days: q["days"].arrayOrNil?.compactMap(\.int) ?? Array(1...7), from: q.so("from") ?? "22:00", to: q.so("to") ?? "07:00", tz: q.so("tz"), calls: q.b("calls")) }
    }
    static func json(_ m: Mute?) -> JSON { m.map { .object(["until": $0.until.map(JSON.string) ?? .null, "calls": .bool($0.calls)]) } ?? .null }
    static func json(_ q: Quiet?) -> JSON { q.map { .of(["days": $0.days, "from": $0.from, "to": $0.to, "tz": $0.tz ?? TimeZone.current.identifier, "calls": $0.calls]) } ?? .null }
}
