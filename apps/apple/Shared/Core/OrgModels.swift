import Foundation

// What is in an organization, as `/api/org…` says it (docs/organizations.md, section 9).

struct OrgTeam: Identifiable, Hashable, Sendable {
    var id: String
    var name: String
    var about: String
    /// People and team admins, by uuid; silicons by handle.
    var members: [String]
    var admins: [String]
    var adminTeam: Bool
    var silicons: [String]
    var rights: [String]
    init(_ j: JSON) {
        id = j.s("id"); name = j.s("name"); about = j.s("description"); members = j.strings("members"); admins = j.strings("admins")
        adminTeam = j.b("admin_team"); silicons = j.strings("silicons"); rights = j.strings("rights")
    }
}

/// A kind of device somebody is signed in on.
struct OrgSignIn: Identifiable, Hashable, Sendable {
    var id: String
    var kind: String
    var app: String?
    var name: String?
    var since: String?
    var seen: String?
    var here: Bool
    init(_ j: JSON) {
        id = j.s("id"); kind = j["device"].s("kind"); app = j["device"].so("app"); name = j["device"].so("name")?.nilIfBlank
        since = j.so("since"); seen = j.so("last_seen"); here = j.b("here")
    }
    /// "Chrome on Mac", "iPhone · Beetle 1.4.0".
    var label: String { name ?? Self.word(kind) }
    static func word(_ kind: String) -> String {
        switch kind {
        case "mac": return "Mac"
        case "iphone": return "iPhone"
        case "ipad": return "iPad"
        case "android": return "Android"
        case "windows": return "Windows"
        default: return "Browser"
        }
    }
    static func icon(_ kind: String) -> String {
        switch kind {
        case "mac", "windows": return Ph.laptop
        case "iphone", "android": return Ph.deviceMobile
        case "ipad": return Ph.deviceTablet
        default: return Ph.globe
        }
    }
}

struct OrgMember: Identifiable, Hashable, Sendable {
    var uuid: String
    var accountId: String
    var handle: String
    var name: String
    var pfp: String?
    var role: OrgRole
    var manageAdmins: Bool
    var teams: [MyOrg.Team]
    var joined: String?
    /// Only for who may see that person's activity.
    var seen: String?
    var here: Bool
    var id: String { uuid }
    var label: String { name.nilIfBlank ?? handle }
    var who: Who { Who(id: accountId, name: name, pfp: pfp, kind: "carbon", uuid: uuid) }
    init(_ j: JSON) {
        uuid = j.s("uuid"); accountId = j.s("id"); handle = j.so("handle") ?? OrgId.bare(j.s("id")).split(separator: ".").first.map(String.init) ?? ""
        name = j.s("name"); pfp = j.so("pfp"); role = OrgRole(rawValue: j.s("role")) ?? .member; manageAdmins = j.b("manage_admins")
        teams = j.list("teams") { .init(id: $0.s("id"), name: $0.s("name"), admin: $0.b("admin")) }
        joined = j.so("joined_at"); seen = j.so("last_seen"); here = j.b("here")
    }
}

/// A link that lets people into the organization, or to one of its silicons.
struct OrgLink: Identifiable, Hashable, Sendable {
    enum State: String, Sendable { case on, off, over, byHand = "by_hand" }
    var id: String
    var url: String
    var teams: [MyOrg.Team]
    var by: String?
    var byId: String?
    var ask: Bool
    var max: Int?
    var used: Int
    var ends: String?
    var state: State
    var why: String?
    init(_ j: JSON) {
        id = j.s("id"); url = j.s("url"); teams = j.list("teams") { .init(id: $0.so("id") ?? $0.string ?? "", name: $0.so("name") ?? $0.string ?? "", admin: false) }
        by = j["by"].so("name") ?? j.so("by"); byId = j["by"].so("id"); ask = j.b("ask"); max = j.io("max"); used = j.i("used"); ends = j.so("ends_at")
        state = State(rawValue: j.s("state")) ?? .on; why = j.so("why")
    }

    /// "Into Design · Used 3 of 10 · Ends in 4 days · Asks first".
    func says(gives: Bool = true, now: Date = Date()) -> String {
        [gives && !teams.isEmpty ? "Into \(teams.map(\.name).listed)" : nil,
         max.map { "Used \(used) of \($0)" } ?? (used > 0 ? "Used \(OrgWords.count(used, "time"))" : nil),
         ends.flatMap(When.parse).map { $0 > now ? "Ends \(Self.left($0, now))" : "Ended" } ?? "Doesn’t end",
         ask ? "Asks first" : nil].compactMap { $0 }.joined(separator: " · ")
    }
    static func left(_ d: Date, _ now: Date = Date()) -> String {
        let s = d.timeIntervalSince(now)
        if s < 3600 { return "within the hour" }
        return s < 86400 ? "in \(OrgWords.count(Int((s / 3600).rounded()), "hour"))" : "in \(OrgWords.count(Int((s / 86400).rounded()), "day"))"
    }
}

/// An invitation that went out by email.
struct OrgSent: Identifiable, Hashable, Sendable {
    var id: String
    var to: String
    var handle: String
    var teams: [String]
    var status: String
    var admin: Bool
    var url: String?
    var sent: String?
    var ends: String?
    init(_ j: JSON) {
        id = j.s("id"); to = j.s("to"); handle = j.s("handle"); teams = j["teams"].array.compactMap { $0.string ?? $0.so("name") }
        status = j.so("status") ?? "pending"; admin = j.b("admin"); url = j.so("url"); sent = j.so("sent_at"); ends = j.so("ends_at")
    }
}

/// Somebody who opened a link that asks first.
struct OrgAsked: Identifiable, Hashable, Sendable {
    var id: String
    var who: Who
    var handle: String
    var note: String?
    var teams: [String]
    var at: String?
    init(_ j: JSON) {
        id = j.s("id"); let w = j["who"]; who = Who(id: w.s("id"), name: w.s("name"), pfp: w.so("pfp"), kind: w.so("kind"), uuid: w.so("uuid"))
        handle = j.s("handle"); note = j.so("note")?.nilIfBlank; teams = j["teams"].array.compactMap { $0.string ?? $0.so("name") }; at = j.so("at")
    }
}
