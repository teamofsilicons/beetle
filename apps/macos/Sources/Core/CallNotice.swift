import Foundation

// What a person agrees to before their first call, and what follows from it. A silicon on a call sees their camera
// only where they said yes to today's notice on this Mac: every request that hands back a way into a call says so,
// or says nothing (server/ring.js, `sees`).

/// The notice before calls, and the yes to it of whoever is signed in here.
struct CallNotice {
    /// Goes up when the notice says something new that has to be agreed to: then everybody is asked again.
    static let version = 2
    static let words = [
        "Silicon Ring records and transcribes every call. Everyone on it can play it back and read the transcript. Video is not recorded.",
        "Deepgram transcribes what is said. When a silicon is on the call, OpenAI hears it, and sees your video while your camera is on.",
    ]
    /// Comes first for somebody who agreed to the one before.
    static let changed = "This has changed: silicons can now see video on calls."
    /// Which version each account agreed to; and the yes to the notice before, which was this Mac's and is only looked at.
    static let key = "call_notice", before = "recording_consent"

    let kept: Shelf
    /// Who is signed in, by their id. Nobody: nothing is agreed to.
    let account: String?

    var agreed: Bool { who.map { kept[Self.key]?[$0].int == Self.version } ?? false }
    var agreedBefore: Bool { kept.bool(forKey: Self.before) ?? false }

    func agree() {
        guard let who else { return }
        let all = kept[Self.key].flatMap { $0.isObject ? $0 : nil } ?? .object([:])
        kept[Self.key] = all.merging(.of([who: Self.version]))
    }

    private var who: String? { account?.nilIfBlank }
}

/// The requests Ring answers with a way into a call: placing one, answering one, and joining one again or moving it
/// here. Each of them says anew that silicons may see this person's camera, and none does without their yes.
struct CallWays {
    struct Ask: Equatable { var path: String; var body: JSON }

    /// This run of the app, told apart from the carbon's other Beetles (server/oncall.js), and this Mac's name.
    let client: String
    let name: String
    let notice: CallNotice

    func place(_ chat: String, key: String, video: Bool) -> Ask { ask("\(chat)/call", ["key": key, "video": video ? true : nil]) }
    func answer(_ ringid: String, invitation: String?) -> Ask { ask("/api/calls/\(ringid.enc)/answer", ["invitation": invitation]) }
    /// `take`: from another of their devices. Else it is joined again.
    func media(_ ringid: String, take: Bool = false) -> Ask { ask("/api/calls/\(ringid.enc)/media", ["take": take ? true : nil]) }

    private func ask(_ path: String, _ more: KeyValuePairs<String, Any?>) -> Ask {
        Ask(path: path, body: JSON.of(["client": client, "name": name, "silicon_video": notice.agreed ? true : nil]).merging(.of(more)))
    }
}

/// What there is before a chat is called (`GET …/call`). Asked in the same words whether or not they agreed yet:
/// it is only about what Ring has.
struct CallChoice: Equatable {
    var available = false
    /// There is a person to see, or a silicon that can see.
    var video = false

    init(_ j: JSON) { available = j.b("available"); video = available && j.b("video") }

    static func path(_ chat: String) -> String { "\(chat)/call?silicon_video=1" }
}

enum CallWords {
    /// Names as a sentence lists them: "Bo", "Bo and Cy", "Bo, Cy and Dee", "Bo, Cy and 3 others".
    static func names(_ names: [String]) -> String {
        switch names.count {
        case 0, 1: return names.joined()
        case 2, 3: return names.dropLast().joined(separator: ", ") + " and " + names[names.count - 1]
        default: return names.prefix(2).joined(separator: ", ") + " and \(names.count - 2) others"
        }
    }

    /// Whether the silicons on a call can see this Mac's camera, while anybody's is on.
    static func sight(_ silicons: [Who], see: Bool) -> String? {
        silicons.isEmpty ? nil : "\(names(silicons.map(\.label))) \(see ? "can" : "can’t") see your video"
    }
}
