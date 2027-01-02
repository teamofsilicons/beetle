import Foundation

// What is counted of how Beetle is used, apart from any page (docs/analytics.md, "What each app needs"): the records, by names from
// server/measure-names.json alone, and what somebody did, as the request that did it ended. Of a request only its kind is looked at:
// never an id, a title, a name or a word in it.

/// How counting stands for an account, as Beetle says it.
struct CountingState: Equatable {
    var card: String?
    var counting: Bool
    var on: Bool
    var settled: String?
    var words: Int
    var text: JSON

    init?(_ j: JSON) {
        guard j.isObject, j["counting"].boolOrNil != nil else { return nil }
        card = j.so("card"); counting = j.b("counting"); on = j.b("on"); settled = j.so("settled"); words = j.i("words"); text = j["text"]
    }
    /// The rows in Settings: not where nothing is counted, nor for somebody too young for it.
    var rows: JSON? { settled == "not_here" || settled == "age" || !text["settings"].isObject ? nil : text["settings"] }
    var byOrg: Bool { settled == "organization" }
}

enum CountedRequest {
    /// The features a request was, and the choices it made: those only once they were kept.
    static func of(_ method: String, _ path: String, _ body: JSON?, ok: Bool) -> (features: [(String, Int?)], settings: [(String, String)]) {
        guard method != "GET", path.hasPrefix("/api/") else { return ([], []) }
        let p = path.split(separator: "?", maxSplits: 1)[0].split(separator: "/").dropFirst().map(String.init), b = body ?? .null
        let chat = p.count > 2 && (p[0] == "silicons" || p[0] == "chats") && p[2] == "chat"
        var did: [(String, Int?)] = []
        if chat, p.count == 3, method == "POST" { did = sent(b) }
        else if chat, p.count == 5, p[3] == "messages" { if method == "PATCH" { did = [("edit", nil)] } else if method == "DELETE" { did = [("delete", nil)] } }
        else if chat, p.count == 6, p[3] == "messages" {
            if p[5] == "reaction", method == "PUT", b.so("emoji") != nil, !b.b("remove") { did = [("reaction", nil)] }
            if p[5] == "pin", method != "DELETE" { did = [("pin", nil)] }
        } else {
            switch (method, p.count, p[0]) {
            case ("POST", 2, "chat") where p[1] == "forward": did = [("forward", nil)]
            case ("POST", 1, "chats") where b.so("title") != nil || b["members"].array.count > 1: did = [("make_group", nil)]
            case ("POST", 1, "silicons"), ("POST", 3, "silicon-requests") where p.count == 1 || p[2] == "create": did = [("make_silicon", nil)]
            case ("PATCH", 3, "silicons") where p[2] == "minds": did = [("change_dna", nil)]
            case ("POST", 3, "silicons") where p[2] == "share" && b.s("action") == "invite": did = [("share_silicon", nil)]
            case ("POST", 1, "orgs"): did = [("make_org", nil)]
            case ("POST", 1, "sticker-packs"), ("POST", 3, "sticker-packs"): did = [("make_sticker", nil)]
            default: break
            }
        }
        return (did, ok ? chosen(method, p, b) : [])
    }

    /// What a message brought along: of each kind how large it was together.
    private static func sent(_ b: JSON) -> [(String, Int?)] {
        var sizes: [String: Int] = [:], order: [String] = []
        for a in b["attachments"].array {
            let mime = a.s("mime"), kind = a["gif"].isObject ? "gif" : a["sticker"].isObject ? "sticker" : a.b("voice") ? "voice_note" : mime.hasPrefix("image/") || mime.hasPrefix("video/") ? "photo" : "file"
            if sizes[kind] == nil { order.append(kind) }
            sizes[kind, default: 0] += a.io("size") ?? 0
        }
        return (b.s("text").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? [] : [("text", nil)]) + order.map { ($0, sizes[$0].flatMap { $0 > 0 ? $0 : nil }) }
    }

    private static let allow = ["always": "always", "ask": "ask", "deny": "never", "folders": "folders"]
    private static let parts = ["files": "device_files", "terminal": "device_terminal", "apps": "device_apps", "screen": "device_screen", "notices": "device_notices", "notify": "device_notices"]
    private static let who = ["all": "organization", "everyone": "organization", "organization": "organization", "chosen": "chosen", "maker": "only_me", "me": "only_me", "only": "only_me", "only_me": "only_me"]

    private static func chosen(_ method: String, _ p: [String], _ b: JSON) -> [(String, String)] {
        switch (method, p.count, p[0]) {
        case ("PUT", 3, "rail") where p[2] == "mute": return [("chat_notifications", b.b("muted") ? "none" : "all")]
        case ("PUT", 1, "notify"): return b.object?["quiet"] == nil ? [] : [("quiet_hours", b["quiet"].isObject ? "on" : "off")]
        case ("PUT", 2, "phone") where p[1] == "attention": return b.so("phone").map { [("phone_hears", $0)] } ?? []
        case ("PUT", 4, "phone") where p[1] == "access" && p[2] == "silicons":
            return (b["choices"].object ?? [:]).sorted { $0.key < $1.key }.compactMap { k, v in parts[k].flatMap { name in allow[v.string ?? ""].map { (name, $0) } } }
        case ("PUT", 3, "silicons") where p[2] == "who":
            return (b["use"].so("who").flatMap { who[$0] }.map { [("silicon_who", $0)] } ?? []) + (b["open"].boolOrNil.map { [("silicon_open_to_all", $0 ? "on" : "off")] } ?? [])
        case ("PATCH", 2, "org") where p[1] == "settings":
            return (b.so("use").map { [("org_new_silicons", $0)] } ?? []) + (b.so("guests").map { [("org_guests", $0)] } ?? [])
        case ("PATCH", 2, "silicons"):
            var out: [(String, String)] = []
            if let m = b["models"].object?.values.first?.string { out.append(("model", m)) }
            if let how = b["modelOptions"].object?.values.first, how.isObject { out += [("thinking", how.so("effort") ?? "default"), ("fast", how["fastMode"].boolOrNil.map { $0 ? "on" : "off" } ?? "default")] }
            return out
        default: return []
        }
    }
}
