import Foundation

// A group as Beetle tells of it (GET /api/chats/<id>): how many are in it, who may do what, who is invited, its link
// and who asks to come in. A Beetle from before this says none of it, and then the page shows what it always did.

/// How many are in a group: people and silicons. Whoever is only invited, or has no account any more, is not in it.
struct GroupCount: Hashable, Sendable {
    var people = 0
    var silicons = 0
    var all: Int { people + silicons }

    init(people: Int = 0, silicons: Int = 0) { self.people = people; self.silicons = silicons }
    init(_ j: JSON) { people = j.i("people"); silicons = j.i("silicons") }
    /// Counted here, as Beetle does, when it did not say.
    init(_ members: [Who]) {
        let all = members.filter { !$0.pending && !$0.deleted && !$0.legacy }
        silicons = all.filter(\.isSilicon).count
        people = all.count - silicons
    }

    /// "1 person", "5 people", "3 people, 2 silicons".
    var words: String {
        let p = people == 0 ? nil : people == 1 ? "1 person" : "\(people) people"
        let s = silicons == 0 ? nil : silicons == 1 ? "1 silicon" : "\(silicons) silicons"
        return [p, s].compactMap { $0 }.joined(separator: ", ").nilIfBlank ?? "Nobody"
    }
}

/// What the one who looks may do in a group, as Beetle says.
struct GroupMay: Hashable, Sendable {
    var name = false, description = false, picture = false, invite = false
    /// Make owners, take people out, and say who may do the rest.
    var manage = false
    var leave = false
    /// Its only owner, who chooses the next one when they leave.
    var heir = false
    /// It can be ended for everybody.
    var end = false

    init(_ j: JSON) {
        name = j.b("name"); description = j.b("description"); picture = j.b("picture"); invite = j.b("invite")
        manage = j.b("manage"); leave = j.b("leave"); heir = j.b("heir"); end = j.b("end")
    }
}

/// What can be left to everyone in a group or kept to its owners, in the order it is shown.
enum GroupRule: String, CaseIterable, Identifiable, Sendable {
    case name, description, picture, invite
    var id: String { rawValue }
    var label: String {
        switch self {
        case .name: return "Change the name"
        case .description: return "Change the description"
        case .picture: return "Change the picture"
        case .invite: return "Add people"
        }
    }
}

/// Someone asked into a group who has not answered yet.
struct GroupInvited: Hashable, Sendable, Identifiable {
    var who = Who()
    /// Who asked them, when Silicon DM says.
    var by: String?
    var id: String { who.id }
    init(_ j: JSON) { who = Who(j); by = j["by"].so("name")?.nilIfBlank }
    init(_ w: Who) { who = w }
}

struct GroupMore: Hashable, Sendable {
    var count: GroupCount?
    var invited: [GroupInvited]?
    var may: GroupMay?
    /// Which of these only its owners may do.
    var owners: Set<GroupRule>?
    var requests = 0

    init() {}
    init(_ j: JSON) {
        count = j.opt("count") { GroupCount($0) }
        invited = j["invited"].arrayOrNil?.map { GroupInvited($0) }
        may = j.opt("may") { GroupMay($0) }
        if let p = j["permissions"].object { owners = Set(GroupRule.allCases.filter { p[$0.rawValue]?.string == "owners" }) }
        requests = j.i("requests")
    }
}

extension ChatInfo {
    /// How many are in it: one number, wherever it is shown.
    var count: GroupCount { more.count ?? GroupCount(members) }
    /// Who is in it. (To the apps Beetle still lists the invited among them.)
    var inside: [Who] { members.filter { !$0.pending } }
    var invited: [GroupInvited] { (more.invited ?? members.filter(\.pending).map { GroupInvited($0) }).filter { !$0.who.deleted } }
    var owners: Int { inside.filter { $0.owner && !$0.deleted }.count }
    /// Who could own it next.
    var heirs: [Who] { inside.filter { !$0.me && !$0.deleted && !$0.legacy } }

    // A Beetle from before `may` says only whether this is one of its owners.
    var mayName: Bool { more.may?.name ?? canManage }
    var mayDescribe: Bool { more.may?.description ?? false }
    var mayPicture: Bool { more.may?.picture ?? canManage }
    var mayInvite: Bool { more.may?.invite ?? canManage }
    var mayManage: Bool { more.may?.manage ?? false }
    var mayTakeOut: Bool { more.may?.manage ?? canManage }
    var mayLeave: Bool { more.may?.leave ?? true }

    /// You first, then its owners, then who is there, then the rest by name.
    func sorted(here: Set<String>) -> [Who] {
        func rank(_ w: Who) -> Int { (w.me ? 0 : 4) + (w.owner ? 0 : 2) + (here.contains(w.id) ? 0 : 1) }
        return inside.sorted { a, b in
            let x = rank(a), y = rank(b)
            return x == y ? a.label.localizedCaseInsensitiveCompare(b.label) == .orderedAscending : x < y
        }
    }
}

/// The link a group is joined by, and who used it and waits to be let in.
struct GroupLink: Hashable, Sendable {
    struct Ask: Hashable, Sendable, Identifiable {
        var id = ""
        var who = Who()
        init(_ j: JSON) { id = j.s("id"); who = Who(j["who"]) }
    }
    /// Nil while it has none.
    var link: String?
    /// Whoever opens it asks first, and is let in by someone there.
    var ask = false
    var requests: [Ask] = []

    init(_ j: JSON) { link = j.so("link")?.nilIfBlank; ask = j.b("ask"); requests = j.list("requests") { Ask($0) } }
}

/// What a group's link opens: the group as it is shown to who is not in it yet.
struct GroupJoin: Hashable, Sendable {
    enum State: String { case inside = "in", asked, invited, out }
    var title = ""
    var about = ""
    var pfp: String?
    var seed = ""
    var count: GroupCount?
    var by = ""
    var ask = false
    var state = State.out
    /// The chat, once they are in it.
    var chat: String?

    init(_ j: JSON) {
        let g = j["group"]
        title = g.s("title"); about = g.s("description"); pfp = g.so("pfp"); seed = g.s("seed"); count = g.opt("count") { GroupCount($0) }
        by = j["by"].s("name"); ask = j.b("ask"); state = j["me"].so("state").flatMap(State.init) ?? .out; chat = j["chat"].so("id")
    }

    /// The token in a link of this Beetle's ("…/#/join/<40 letters and digits>"), or nil.
    static func token(_ fragment: String?) -> String? {
        guard let f = fragment, f.hasPrefix("/join/") else { return nil }
        let t = String(f.dropFirst(6))
        return t.count == 40 && t.allSatisfy { $0.isHexDigit && !$0.isUppercase } ? t : nil
    }
}

/// Why a file in a chat can't be opened, in Beetle's own words (server/latecomers.js). Anything else that goes wrong
/// with a file (no network, a Beetle that is restarting) is not one of these, and is tried again as ever.
struct FileRefusal: Hashable, Sendable {
    static let codes: Set<String> = ["file_gone", "file_closed", "sender_away", "share_pending", "not_in_chat", "file_busy"]
    var code: String
    var words: String

    /// Nothing will bring it back.
    var over: Bool { code == "file_gone" }

    init?(_ e: ApiError) {
        guard Self.codes.contains(e.code) else { return nil }
        code = e.code; words = e.saying
    }

    init?(_ body: Data, status: Int) {
        guard body.count < 20_000, let e = JSON.parse(body)?["error"], let c = e.so("code") else { return nil }
        self.init(ApiError(status: status, code: c, message: e.s("message"), hint: e.so("hint")))
    }
}
