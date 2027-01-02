import Foundation

// The calls the carbon is on, on whichever of their devices (server/oncall.js). To Silicon Ring every
// Beetle is one and the same device, so each says who it is (`client`), and Beetle keeps which has a call.

/// A call the carbon is on now, and where.
struct OnCall: Hashable, Sendable {
    var ringid = ""
    var state = ""
    var with = Who()
    var group = false
    var others: [Who] = []
    /// The device's name, when it is known, and whether it is a Beetle (else Silicon Ring's own app).
    var device: String?
    var platform: String?
    var beetle = true
    /// The Beetle that has it; nil when that is not known.
    var client: String?
    /// On this very install: the app was started again, or another window has it.
    var here = false
    var video = false
    /// The account of this device the carbon is on it with.
    var owner: Owner?

    init(_ j: JSON) {
        ringid = j.s("ringid"); state = j.s("state"); with = Who(j["with"]); group = j.b("group"); others = j.list("others", Who.init)
        device = j["device"].so("name")?.nilIfBlank; platform = j["device"].so("platform")?.nilIfBlank
        beetle = j["beetle"].boolOrNil ?? true; client = j.so("client")?.nilIfBlank
        here = j["device"].b("here") || j.b("here"); video = j.b("video")
    }

    /// The one to offer as "Move here": going on, not in this Beetle, and not put aside by the carbon.
    static func offered(_ list: [OnCall], client: String, left: Set<String>) -> OnCall? {
        list.first { !$0.ringid.isEmpty && $0.state == "active" && $0.client != client && !left.contains($0.ringid) }
    }
}

/// Whether a call coming in rings in Beetle on this device.
enum WhoRings {
    /// It does everywhere, whether Silicon Ring's own app is here too or not, until the carbon turns it off on this device.
    /// Nothing chosen (nil) is not off.
    static func beetle(chosen: Bool?) -> Bool { chosen ?? true }
    /// Under the switch in Settings.
    static func words(_ on: Bool) -> String { on ? "Calls ring here, and you can answer them here" : "Off: calls ring everywhere else you use Beetle" }
}
