import Foundation

// What a person agrees to before their first call, and what follows from it. A silicon on a call sees their camera
// only where they said yes to today's notice on this device: every request that hands back a way into a call says so,
// or says nothing (server/ring.js, `sees`). Each app keeps the yes its own way (`Prefs.agreedToCalls`).

/// The call notice, the same words before every call in all of Beetle's apps. Other words need another number
/// (`version`), so that everybody is asked again.
enum CallNotice {
    static let version = 3
    static let words = [
        "Silicon Ring records and transcribes every call. Everyone on it can play it back and read the transcript. Video is not recorded.",
        "Deepgram transcribes what is said. When a silicon is on the call, OpenAI hears it, and sees your video while your camera is on, or the screen you share.",
    ]
    /// First, to somebody who agreed to an older one.
    static let changed = "This has changed: silicons can now see video and shared screens on calls."
}

/// The requests Ring answers with a way into a call: placing one, answering one, joining one of a group, and joining one
/// again or moving it here. Each of them says anew that silicons may see this person's camera, and none does without their yes.
struct CallWays {
    struct Ask: Equatable { var path: String; var body: JSON }

    /// This run of the app, told apart from the carbon's other Beetles (server/oncall.js), and this device's name.
    let client: String
    let name: String
    /// They said yes to the notice as it reads today.
    let agreed: Bool

    func place(_ chat: String, key: String, video: Bool) -> Ask { ask("\(chat)/call", ["key": key, "video": video ? true : nil]) }
    func answer(_ ringid: String, invitation: String?) -> Ask { ask("/api/calls/\(ringid.enc)/answer", ["invitation": invitation]) }
    /// One that goes on in a group without them.
    func join(_ ringid: String) -> Ask { ask("/api/calls/\(ringid.enc)/join", [:]) }
    /// `take`: from another of their devices. Else it is joined again.
    func media(_ ringid: String, take: Bool = false) -> Ask { ask("/api/calls/\(ringid.enc)/media", ["take": take ? true : nil]) }

    private func ask(_ path: String, _ more: KeyValuePairs<String, Any?>) -> Ask {
        Ask(path: path, body: JSON.of(["client": client, "name": name, "silicon_video": agreed ? true : nil]).merging(.of(more)))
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

    /// Whether the silicons on a call can see this device's camera, while anybody's is on.
    static func sight(_ silicons: [Who], see: Bool) -> String? {
        silicons.isEmpty ? nil : "\(names(silicons.map(\.label))) \(see ? "can" : "can’t") see your video"
    }
}

/// Joining a call's room takes its time: the room before it is let go of, and Ring is asked for a way in.
/// Meanwhile the person may hang up, answer another call, or mute. What still counts then is decided here,
/// without a room, so that a microphone never goes into a call that was given up.
@MainActor
final class CallTurn {
    /// As the person has it now, not as it was when the join began.
    var muted = false
    private var turn = 0

    /// The first line of every way out of a room: a join that still waits is over with it.
    func out() { turn += 1 }

    /// Lets go of the room before (`leave`, which comes through `out` before it first waits), and throws when
    /// they hung up meanwhile or another call began.
    func join(muted: Bool, leaving leave: @MainActor () async -> Void) async throws {
        self.muted = muted
        let mine = turn + 1
        await leave()
        guard turn == mine else { throw CancellationError() }
    }

    /// What Ring answers counts only while the call it was asked for is still on.
    static func asked<T>(while on: @MainActor () -> Bool, _ ask: @MainActor () async throws -> T) async throws -> T {
        let got = try await ask()
        guard on() else { throw CancellationError() }
        return got
    }
}
