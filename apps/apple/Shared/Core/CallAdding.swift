import Foundation

// Who comes to a call that is on and who leaves it: adding somebody (`POST /api/calls/:ringid/invite`), taking somebody off
// it (`…/remove`), one that goes on in a group and can still be joined (`…/join`), and how a call that grew or shrank is shown.
// Ring's own rules: whoever is on a call may add others. Whoever placed it may take anybody off it, the others those they
// added; for one who is still being rung, that stops the ring.

/// Someone else on a call of several: on it, or still being rung.
struct CallFace: Hashable, Identifiable, Sendable {
    var who: Who
    var on: Bool
    /// Who they are in the call's room.
    var media: String?
    var id: String { who.uuid ?? who.id }
}

/// What a call goes by: who it is with, or everybody's names.
struct CallTitle: Equatable, Sendable {
    var who: Who
    var title: String
    var group = false
}

/// Somebody who could not be rung, and why.
struct NotRung: Hashable, Sendable {
    var who: Who
    var code = ""
    var message = ""
    init(_ j: JSON) { who = Who(j); code = j.s("code"); message = j.s("message") }
}

/// What Beetle answers when people are added: the call as it is now, and who was not rung.
struct CallAdded: Sendable {
    /// As many as Beetle takes at once.
    static let most = 20
    var call: RingCall
    var notRung: [NotRung]

    init(_ j: JSON) {
        let c = RingCall(j["call"]), there = c.there
        call = c
        // One who is on it or rung all the same (asked again after a break, or added by somebody else meanwhile) is not missing.
        notRung = j.list("notRung", NotRung.init).filter { !there.contains($0.who.id) }
    }

    static func ask(_ ringid: String, _ who: [Who], key: String) -> CallWays.Ask {
        .init(path: "/api/calls/\(ringid.enc)/invite", body: .of(["to": who.map(\.id), "key": key]))
    }

    /// Those of `who` that were rung, by their invitation.
    func rung(_ who: [Who]) -> [String: Who] {
        let missed = Set(notRung.map(\.who.id))
        return who.reduce(into: [:]) { out, w in
            guard !missed.contains(w.id), let i = call.invitations.last(where: { $0.to?.id == w.id }) else { return }
            out[i.invitationId] = w
        }
    }
}

/// A call that goes on in a group without the carbon, as the feed says it (`open`, server/ringing.js): they can join it.
struct GroupCall: Hashable, Sendable {
    var ringid = ""
    /// The group it was placed in, and its chat here.
    var cid = ""
    var key: String { "c:\(cid)" }
    var count = 0
    var on: [Who] = []
    /// It has, or had, a camera on.
    var video = false

    init(_ j: JSON) {
        ringid = j.s("ringid"); cid = j.s("cid"); on = j.list("on", Who.init); count = max(j.i("count"), on.count); video = j.b("video")
    }

    /// "Ana and Nova are on a call".
    var words: String {
        let names = on.map { $0.isSilicon ? $0.label : $0.label.split(whereSeparator: \.isWhitespace).first.map(String.init) ?? $0.label }
        if names.isEmpty { return "A call is going on" }
        // (Of many, Beetle may name only the first.)
        let more = count - names.count
        let all = more > 0 ? "\(names.prefix(2).joined(separator: ", ")) and \(count - min(2, names.count)) other\(count - min(2, names.count) == 1 ? "" : "s")" : CallWords.names(names)
        return "\(all) \(count == 1 ? "is" : "are") on a call"
    }
}

extension RingAccount {
    var key: String { uuid ?? id }
}

extension RingCall {
    /// The ids of everybody on it or still rung, the carbon's own too: nobody of them can be added.
    var there: Set<String> {
        Set(participants.filter { $0.state == "joined" }.map(\.account.id) + invitations.filter { $0.state == "ringing" }.compactMap(\.to?.id))
    }

    /// Who else is on a call of several: joined, or still rung, in the order they were rung. `me`: the carbon's key.
    /// `asking`: those Beetle was asked to ring and has not answered about.
    func seats(me: String, asking: [Who] = []) -> [CallFace] {
        guard invitations.count >= 2 || !asking.isEmpty else { return [] }
        var seen: Set<String> = [me]
        var out: [CallFace] = []
        for a in [createdBy] + invitations.map(\.to) {
            guard let a, !a.key.isEmpty, !seen.contains(a.key) else { continue }
            let on = participants.contains { $0.state == "joined" && $0.account.key == a.key }
            if on || invitations.contains(where: { $0.state == "ringing" && $0.to?.key == a.key }) {
                seen.insert(a.key)
                out.append(CallFace(who: a.who, on: on))
            }
        }
        return out + asking.filter { w in !out.contains { $0.who.id == w.id } }.map { CallFace(who: $0, on: false) }
    }

    /// The same, with what the call goes by as people come and go. `began`: what it went by at first; nil for a chat's
    /// own call, which keeps the chat's name. No name in the answer: it stays as it is.
    func seated(me: String, asking: [Who] = [], began: CallTitle?) -> (people: [CallFace], name: CallTitle?) {
        let people = seats(me: me, asking: asking)
        guard let began else { return (people, nil) }
        if invitations.count < 2, asking.isEmpty { return ([], began) }
        guard let one = people.first else { return ([], nil) }
        if people.count == 1 {
            let same = one.who.id == began.who.id
            let name = CallTitle(who: same ? began.who : one.who, title: same && !began.title.isBlank ? began.title : one.who.label)
            // Alone on it while somebody is still rung: that they are not there yet has to show.
            return (one.on || state == "ringing" ? [] : people, name)
        }
        let title = CallWords.names(people.map(\.who.label))
        return (people, CallTitle(who: Who(id: ringid, name: title), title: title, group: true))
    }

    /// Whether the carbon (`me`: their key) may take this one off the call, or stop their ring. Ring has the last word.
    func mayRemove(_ who: Who, me: String) -> Bool {
        let them = who.uuid ?? who.id
        guard !me.isEmpty, !them.isEmpty, them != me else { return false }
        return createdBy?.key == me || invitations.contains { $0.to?.key == them && $0.from?.key == me }
    }

    /// Somebody took the carbon off it: no hanging up of their own.
    func wasRemoved(me: String) -> Bool { participants.contains { $0.removed && $0.state != "joined" && $0.account.key == me } }

    /// Those of `added` (by invitation) whose ring is over, and how it ended.
    func settled(_ added: [String: Who]) -> [(id: String, who: Who, state: String)] {
        invitations.compactMap { i in i.state == "ringing" ? nil : added[i.invitationId].map { (i.invitationId, $0, i.state) } }
    }
}

extension CallWords {
    /// Who was not rung, and why in a few words.
    static func notRung(_ missed: [NotRung]) -> String? {
        let busy = missed.filter { $0.code == "busy" }, rest = missed.filter { $0.code != "busy" }
        var out: [String] = []
        if !busy.isEmpty { out.append(onAnother(busy.map(\.who.label))) }
        if !rest.isEmpty { out.append("Couldn’t ring \(names(rest.map(\.who.label)))." + (rest.count == 1 && !rest[0].message.isBlank ? " \(rest[0].message)" : "")) }
        return out.joined(separator: " ").nilIfBlank
    }

    /// What the menu at somebody's face offers.
    static func taking(_ f: CallFace) -> String { f.on ? "Remove \(f.who.label) from the call" : "Stop ringing \(f.who.label)" }

    /// What is said of this device's screen while it is shown to the others, and of the silicons on the call.
    static func sharing(_ silicons: [Who], see: Bool) -> String {
        "You’re sharing your screen" + (silicons.isEmpty ? "" : ". \(names(silicons.map(\.label))) \(see ? "can" : "can’t") see it")
    }

    /// Who was rung and did not come. Nothing of those who did, or whose ring was only put away.
    static func didNotCome(_ settled: [(id: String, who: Who, state: String)]) -> String? {
        func those(_ state: String) -> [String] { settled.filter { $0.state == state }.map(\.who.label) }
        let declined = those("declined"), missed = those("missed"), busy = those("busy")
        return [declined.isEmpty ? nil : "\(names(declined)) declined.", missed.isEmpty ? nil : "\(names(missed)) didn’t pick up.", busy.isEmpty ? nil : onAnother(busy)]
            .compactMap { $0 }.joined(separator: " ").nilIfBlank
    }

    private static func onAnother(_ who: [String]) -> String { "\(names(who)) \(who.count == 1 ? "is" : "are") on another call." }
}
