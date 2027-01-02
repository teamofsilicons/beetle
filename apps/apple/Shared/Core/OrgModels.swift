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
    /// The very one that asks.
    var this: Bool
    init(_ j: JSON) {
        this = j.b("this")
        id = j.s("id"); kind = j["device"].s("kind"); app = j["device"].so("app"); name = (j["device"]["name"].so("name") ?? j["device"].so("name"))?.nilIfBlank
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
    /// Beetle says when they were here, even if that is never.
    var seenKnown: Bool
    var id: String { uuid }
    var label: String { name.nilIfBlank ?? handle }
    var who: Who { Who(id: accountId, name: name, pfp: pfp, kind: "carbon", uuid: uuid) }
    init(_ j: JSON) {
        uuid = j.s("uuid"); accountId = j.s("id")
        let bare = OrgId.bare(j.s("id")).split(separator: ".").first
        handle = j.so("handle") ?? bare.map(String.init) ?? ""
        name = j.s("name"); pfp = j.so("pfp"); role = OrgRole(rawValue: j.s("role")) ?? .member; manageAdmins = j.b("manage_admins")
        teams = j.list("teams") { .init(id: $0.s("id"), name: $0.s("name"), admin: $0.b("admin")) }
        joined = j.so("joined_at"); seen = j.so("last_seen"); here = j.b("here"); seenKnown = j.object?["last_seen"] != nil
    }
}

/// A link that lets people into the organization, or to one of its silicons.
struct OrgLink: Identifiable, Hashable, Sendable {
    enum State: String, Sendable { case on, off, over, byHand = "by_hand" }
    var id: String
    var url: String
    var teams: [MyOrg.Team]
    var by: String?
    var byUuid: String?
    var ask: Bool
    var max: Int?
    var used: Int
    var ends: String?
    var state: State
    var why: String?
    init(_ j: JSON) {
        id = j.s("id"); url = j.s("url"); teams = j.list("teams") { .init(id: $0.so("id") ?? $0.string ?? "", name: $0.so("name") ?? $0.string ?? "", admin: false) }
        by = j["by"].so("name") ?? j.so("by"); byUuid = j["by"].so("uuid"); ask = j.b("ask"); max = j.io("max"); used = j.i("used"); ends = j.so("ends_at")
        state = State(rawValue: j.s("state")) ?? .on; why = j.so("why")
    }

    /// "Into Design · Used 3 of 10 · Ends in 4 days · Asks first".
    func says(gives: Bool = true, now: Date = Date()) -> String {
        var all: [String] = []
        if gives, !teams.isEmpty { all.append("Into \(teams.map(\.name).listed)") }
        if let max { all.append("Used \(used) of \(max)") } else if used > 0 { all.append("Used \(OrgWords.count(used, "time"))") }
        if let end = When.parse(ends) { all.append(end > now ? "Ends \(Self.left(end, now))" : "Ended") } else { all.append("Doesn’t end") }
        if ask { all.append("Asks first") }
        return all.joined(separator: " · ")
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
    var by: String?
    var url: String?
    var sent: String?
    var ends: String?
    init(_ j: JSON) {
        id = j.s("id"); to = j.s("to"); handle = j.s("handle"); teams = j["teams"].array.compactMap { $0.string ?? $0.so("name") }
        status = j.so("status") ?? "pending"; admin = j.b("admin"); by = j["by"].so("name")?.nilIfBlank; url = j.so("url"); sent = j.so("sent_at"); ends = j.so("ends_at")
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

/// Who in an organization can use one of its silicons.
struct OrgUse: Hashable, Sendable {
    enum Who: Hashable, Sendable {
        /// As the organization decides for all of them.
        case like
        case everyone, chosen
    }
    var who = Who.like
    var teams: [String] = []
    var people: [String] = []
    init() {}
    init(_ who: Who, teams: [String] = [], people: [String] = []) { self.who = who; self.teams = teams; self.people = people }
    init(_ j: JSON) { who = j.s("who") == "everyone" ? .everyone : j.s("who") == "chosen" ? .chosen : .like; teams = j.strings("teams"); people = j.strings("people") }
    var json: JSON { .object(["who": who == .like ? .null : .string(who == .everyone ? "everyone" : "chosen"), "teams": .array(teams.map(JSON.string)), "people": .array(people.map(JSON.string))]) }
}

/// An organization's id, and a handle in it.
enum OrgId {
    /// As Silicon Organizations has both an organization's id and a handle in it.
    static func fits(_ s: String) -> Bool { s.wholeMatch(of: /[a-z0-9_-]{3,30}/) != nil }
    /// What can be typed of it: small letters, and a dash where a space was meant.
    static func clean(_ s: String) -> String { String(s.lowercased().replacing(/^(c|si):/, with: "").replacing(/\s/, with: "-").filter { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") }.prefix(30)) }
    /// A name as an id: "Acme & Söhne" is "acme-sohne".
    static func slug(_ s: String) -> String {
        let plain = s.applyingTransform(.toLatin, reverse: false)?.applyingTransform(.stripDiacritics, reverse: false) ?? s
        let out = plain.lowercased().replacing(/[^a-z0-9_-]+/, with: "-").replacing(/^-+/, with: "")
        return String(String(out.prefix(30)).replacing(/-+$/, with: ""))
    }
    static func bare(_ s: String) -> String { String(s.replacing(/^(c|si):/, with: "")) }
}

/// What is said of organizations in more than one place.
enum OrgWords {
    static func guestSees(_ org: String, _ silicon: String) -> String {
        "\(org) sees when you talk to \(silicon) and how much, not what. But \(silicon) keeps a log of its work, and what you write to it can be in there. Whoever looks after \(silicon) can open that log."
    }
    /// The silicons of one Home share their files: said wherever somebody decides something by it.
    static func oneHome(_ org: String) -> String { "\(org)’s silicons share one Home and can read each other’s files." }
    static let tellOnly = "So tell a silicon only what people who use the others may know too."
    static let silicon = "A silicon is an AI agent with a name, a memory and work of its own."
    static func count(_ n: Int, _ one: String, _ many: String? = nil) -> String { "\(n) \(n == 1 ? one : many ?? one + "s")" }
}

extension Array where Element == String {
    /// "Design", "Design and Support", "Design, Support and Sales".
    var listed: String { count < 2 ? first ?? "" : "\(dropLast().joined(separator: ", ")) and \(last ?? "")" }
}
