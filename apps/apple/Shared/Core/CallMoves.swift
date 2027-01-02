import Foundation

// A call sent from one of the carbon's devices to another (server/oncall.js): the devices it can go to, an
// offer of it, and how it was on the device it came from.

/// One of the carbon's devices, as Silicon Ring knows it: a Beetle, or Ring's own app.
struct CallDevice: Hashable, Sendable, Identifiable {
    var id = ""
    var name = ""
    var platform: String?
    var app: String?
    /// It can be asked now: open, or woken by a push.
    var reachable = false

    init(id: String = "", name: String = "", platform: String? = nil, app: String? = nil, reachable: Bool = false) {
        self.id = id; self.name = name; self.platform = platform; self.app = app; self.reachable = reachable
    }

    init(_ j: JSON) {
        id = j.s("id"); name = j.s("name"); platform = j.so("platform")?.nilIfBlank; app = j.so("app")?.nilIfBlank; reachable = j.b("reachable")
    }

    var isRing: Bool { app == "Ring" }
    /// "MacBook Pro", or what it is when it has no name; Ring's own app says so, since the same phone may have both.
    var label: String {
        let n = name.nilIfBlank ?? (isRing ? "Silicon Ring" : "Another device")
        return isRing && n != "Silicon Ring" ? "\(n) (Ring)" : n
    }

    /// What it looks like, for its picture in a list.
    enum Shape { case phone, tablet, laptop, desktop, web }
    var shape: Shape {
        let p = (platform ?? "").lowercased(), n = name.lowercased()
        if p.hasPrefix("ipad") || n.contains("ipad") || n.contains("tab") { return .tablet }
        if p.hasPrefix("i") || p.hasPrefix("android") { return .phone }
        if p.hasPrefix("mac") { return .laptop }
        if p.hasPrefix("win") || p.hasPrefix("linux") { return .desktop }
        return .web
    }
}

/// A call one of their devices is asked to take. Nothing moves until that one takes it.
struct CallOffer: Hashable, Sendable {
    var ringid = ""
    var with = Who()
    var group = false
    var others: [Who] = []
    var from = CallDevice()
    var to = CallDevice()
    var video = false
    var expiresInMs = 60_000
    /// The account of this device the call is in.
    var owner: Owner?
    func of(_ who: Owner?) -> CallOffer { var o = self; o.owner = who; return o }

    init(ringid: String, with: Who, to: CallDevice) { self.ringid = ringid; self.with = with; self.to = to }

    init(_ j: JSON) {
        ringid = j.s("ringid"); with = Who(j["with"]); group = j.b("group"); others = j.list("others", Who.init)
        from = CallDevice(j["from"]); to = CallDevice(j["to"]); video = j.b("video")
        expiresInMs = min(60_000, max(0, j.io("expires_in_ms") ?? 60_000))
    }
}

/// How the call was on the device it came from: joined here the same way.
struct CallHandoff: Hashable, Sendable {
    var from: String?
    var muted = false
    var camera = false

    init(_ j: JSON) { from = j["from"].so("name")?.nilIfBlank ?? j.so("from")?.nilIfBlank; muted = j.b("muted"); camera = j.b("camera") }
}

/// Why an offer of a call is gone, as the device that sent it says it. nil: nothing to say.
enum CallOfferEnd {
    static func words(_ reason: String?, _ name: String) -> String? {
        switch reason ?? "" {
        case "declined": return "Not taken on \(name)."
        case "expired": return "No answer on \(name)."
        default: return nil
        }
    }
}
